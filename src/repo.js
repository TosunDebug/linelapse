import { existsSync, statSync } from 'node:fs';
import { basename, dirname, relative, resolve, sep } from 'node:path';
import { UserError } from './errors.js';
import { git, normalizeRemote, repoName } from './git.js';
import { FORMAT, buildHistory, explainPartialClone, isShallow, publisher, resolveCommit, topLevel } from './history.js';

// --no-follow: with log.follow set, git would follow the folder as if it were a file.
const LOG = ['log', '--no-show-signature', '--no-ext-diff', '--no-textconv', '--no-color', '--encoding=UTF-8',
  '--no-follow', '--root', '--raw', '--numstat', '--no-abbrev', '-z', `--format=${FORMAT}`, '-M'];
const isFile = (mode) => mode.startsWith('100');

/** Commits with their changed paths, from `--raw --numstat -z` output (with or without commit headers). */
function parse(output) {
  const tokens = output.toString('utf8').split('\0');
  const commits = [];
  let commit = { entries: [] };
  let stats = 0;
  for (let i = 0; i < tokens.length; i++) {
    if (/^\x01[0-9a-f]{40,64}$/.test(tokens[i])) {
      const [parents, authorName, authorEmail, date, subject, body] = tokens.slice(i + 1, i + 7);
      commits.push(commit = { hash: tokens[i].slice(1), parents: parents ? parents.split(' ') : [], authorName, authorEmail, date, subject, body, entries: [] });
      stats = 0;
      i += 6;
      continue;
    }
    const token = tokens[i].replace(/^\n+/, '');
    const stat = /^(\d+|-)\t(\d+|-)\t([\s\S]*)$/.exec(token);
    if (token.startsWith(':')) {
      const [oldMode, newMode, , , status] = token.slice(1).split(' ');
      const from = tokens[++i];
      const path = /^[RC]/.test(status) ? tokens[++i] : from;
      commit.entries.push({ oldMode, newMode, from, path });
    } else if (stat) {
      // git prints all raw rows of a commit, then the numstat rows in the same order.
      const entry = commit.entries[stats++];
      entry.binary = stat[1] === '-';
      entry.added = Number(stat[1]) || 0;
      entry.removed = Number(stat[2]) || 0;
      if (!stat[3]) i += 2;
    }
  }
  return commits.length ? commits : [commit];
}

/** Every file of a tree with its line count, as a diff from the empty tree. */
async function treeAt(top, hash, paths) {
  const empty = (await git(top, ['hash-object', '-t', 'tree', '--stdin'], '')).toString().trim();
  const output = await git(top, ['diff-tree', '-r', '--no-renames', '--no-ext-diff', '--no-textconv', '--raw', '--numstat', '--no-abbrev', '-z', empty, hash, ...paths]);
  return parse(output)[0].entries;
}

/**
 * Give every file one index through renames and re-creation, and count its lines after each commit.
 * `count` is null while the file is not in the tree.
 */
function track(start, commits) {
  const files = [];
  const live = new Map();
  const gone = new Map();
  const skipped = { symlink: new Set(), submodule: new Set() };
  const identify = (from, path) => {
    const file = live.get(from) ?? gone.get(path) ?? files.push({ path, count: null, binary: false }) - 1;
    live.delete(from);
    gone.delete(path);
    live.set(path, file);
    files[file].path = path;
    return file;
  };
  const apply = ({ oldMode, newMode, from, path, added, removed, binary }) => {
    const before = isFile(oldMode);
    const after = isFile(newMode);
    for (const mode of [oldMode, newMode]) {
      if (mode === '120000') skipped.symlink.add(path);
      if (mode === '160000') skipped.submodule.add(path);
    }
    if (!before && !after) return null;
    const file = identify(from, path);
    const info = files[file];
    info.binary ||= binary;
    const had = info.count ?? 0;
    if (!after) {
      live.delete(path);
      gone.set(path, file);
      info.count = null;
      return { file, from, path, change: [file, 0, had, null] };
    }
    // A symlink or submodule that became a file was one line of text to git.
    info.count = had + added - removed + (!before && oldMode !== '000000' ? 1 : 0);
    return { file, from, path, change: before ? [file, added, removed, info.count] : [file, info.count, 0, info.count] };
  };
  const first = start.map(apply).filter(Boolean).map(({ file }) => [file, files[file].count]);
  const changes = commits.map((c) => c.entries.map(apply).filter(Boolean));
  return { files, start: first, changes, skipped };
}

/** For every merge on the main line, oldest first, the commits it brought in (newest first). */
async function sideCommits(top, sha, base) {
  const rows = (await git(top, ['rev-list', '--parents', '--topo-order', sha, ...(base ? [`^${base}`] : [])])).toString().trim().split('\n');
  const parents = new Map(rows.map((row) => row.split(' ')).map(([hash, ...rest]) => [hash, rest]));
  const order = new Map([...parents.keys()].map((hash, i) => [hash, i]));
  const main = [];
  for (let hash = sha; parents.has(hash); hash = parents.get(hash)[0]) main.push(hash);
  const seen = new Set(main);
  const merges = new Map();
  for (const hash of main.reverse()) {
    const queue = parents.get(hash).slice(1);
    const brought = [];
    while (queue.length) {
      const next = queue.pop();
      if (seen.has(next) || !parents.has(next)) continue;
      seen.add(next);
      brought.push(next);
      queue.push(...parents.get(next));
    }
    if (brought.length) merges.set(hash, brought.sort((a, b) => order.get(a) - order.get(b)));
  }
  return merges;
}

/** Split `total` in proportion to the weights, whole numbers that add up to it. */
function share(total, weights) {
  const sum = weights.reduce((a, b) => a + b, 0);
  const exact = weights.map((w) => (total * w) / sum);
  const out = exact.map(Math.floor);
  const left = total - out.reduce((a, b) => a + b, 0);
  exact.map((x, i) => [x - out[i], i]).sort((a, b) => b[0] - a[0] || a[1] - b[1]).slice(0, left).forEach(([, i]) => out[i]++);
  return out;
}

/**
 * Who wrote the lines a merge added: the side commits that touched the file, by the lines each added.
 * Sets change[4] = [[source, lines], ...] and returns the source commits.
 */
async function creditMerges(top, sha, base, commits, changes, paths) {
  const merges = await sideCommits(top, sha, base);
  const wanted = commits.map((c, i) => ({ hash: c.hash, changes: changes[i].filter(({ change }) => change[1] > 0) }))
    .filter((m) => merges.has(m.hash) && m.changes.length);
  if (!wanted.length) return [];
  const output = await git(top, [...LOG, '--no-walk=unsorted', '--stdin', ...paths], wanted.flatMap((m) => merges.get(m.hash)).join('\n'));
  // Merges show no diff here, and in a shallow clone a parentless commit is where history was cut.
  const shallow = await isShallow(top);
  const side = new Map(parse(output).filter((c) => c.hash && c.parents.length < 2 && !(shallow && !c.parents.length)).map((c) => [c.hash, c]));
  const sources = new Map();
  for (const merge of wanted) {
    const names = new Map();
    for (const { from, path, change } of merge.changes) names.set(path, change[0]).set(from, change[0]);
    const writers = new Map();
    for (const commit of merges.get(merge.hash).map((hash) => side.get(hash)).filter(Boolean)) {
      for (const entry of commit.entries) {
        const file = names.get(entry.path);
        if (file === undefined) continue;
        names.set(entry.from, file);
        if (!entry.added || !isFile(entry.newMode)) continue;
        if (!writers.has(file)) writers.set(file, []);
        writers.get(file).push([commit, entry.added]);
      }
    }
    for (const { change } of merge.changes) {
      const list = writers.get(change[0]);
      if (!list) continue;
      // Lines beyond what the side added were written in the merge itself and stay with it.
      const lines = share(Math.min(change[1], list.reduce((sum, [, n]) => sum + n, 0)), list.map(([, n]) => n));
      change[4] = list.map(([commit], i) => {
        if (!sources.has(commit)) sources.set(commit, sources.size);
        return [sources.get(commit), lines[i]];
      }).filter(([, n]) => n);
    }
  }
  return [...sources.keys()];
}

async function collect(top, sha, prefix, since, max) {
  const paths = prefix ? ['--', prefix] : [];
  const range = since ? [`--since=${since}`] : [];
  const output = await git(top, [...LOG, '--first-parent', '--diff-merges=first-parent', `--max-count=${max + 1}`, ...range, sha, ...paths]);
  let commits = parse(output).filter((c) => c.hash);
  if (!commits.length) throw new UserError(`No git history${prefix ? ` for ${prefix}` : ''}${since ? ` since ${since}` : ''}`);
  const overMax = commits.length > max;
  commits = commits.slice(0, max).reverse();
  const base = commits[0].parents[0];
  // In a shallow clone the parentless first commit is the cut: it is the starting state, not a change.
  const cut = !base && await isShallow(top);
  const start = base || cut ? await treeAt(top, base ?? commits[0].hash, paths) : [];
  if (cut) commits[0].entries = [];
  const tracked = track(start, commits);
  const sides = commits.some((c) => c.parents.length > 1) ? await creditMerges(top, sha, base, commits, tracked.changes, paths) : [];
  return { commits, sides, ...tracked, truncated: overMax || cut || Boolean(base && (!prefix || start.length)) };
}

const isDirectory = (path) => {
  try {
    return statSync(path).isDirectory();
  } catch {
    return false;
  }
};

/** The repository that holds `path` (it may be gone from disk) and the path inside it. */
async function inRepo(repo, path) {
  const target = resolve(repo ?? process.cwd(), path ?? '.');
  let dir = target;
  while (!isDirectory(dir) && dir !== dirname(dir)) dir = dirname(dir);
  const { top, prefix } = await topLevel(dir);
  const inside = path === undefined ? '' : (prefix + relative(dir, target).split(sep).join('/')).replace(/\/$/, '');
  return { target, top, path: inside };
}

/**
 * Is `path` a folder or a file at `rev`? git knows about what the disk no longer has.
 * `at` is set when git answered "file", so the film does not depend on what is on disk now.
 */
export async function kindOf({ repo, path, rev = 'HEAD' }) {
  const disk = { folder: isDirectory(resolve(repo ?? '.', path)) };
  // Bad arguments are reported by the film builder.
  if (rev.startsWith('-') || (repo && !existsSync(repo))) return disk;
  try {
    const found = await inRepo(repo, path);
    const { top } = found;
    const sha = await resolveCommit(top, rev);
    let type = await git(top, ['cat-file', '-t', `${sha}:${found.path}`]).then((o) => o.toString().trim(), () => null);
    if (!type) {
      // Gone at this revision: see what the last commit that touched it removed.
      const names = (await git(top, ['log', '-1', '--no-show-signature', '--no-follow', '--first-parent', '--diff-merges=first-parent',
        '--no-renames', '--name-only', '-z', '--format=', sha, '--', found.path])).toString().split('\0').map((n) => n.replace(/^\n+/, ''));
      if (names.some((n) => n.startsWith(`${found.path}/`))) type = 'tree';
      else if (names.includes(found.path)) type = 'blob';
    }
    if (type === 'tree') return { folder: true };
    if (type === 'blob') return { folder: false, at: { top, path: found.path } };
  } catch { /* the film builder reports what is wrong */ }
  return disk;
}

/**
 * The history of a whole repository or one folder: paths and line counts only, never file text.
 * Returns { data, fileFilm } where fileFilm(index) is the line film of data.files[index].
 */
export async function buildRepo({ repo, dir, rev = 'HEAD', since, max = 2000, redactAuthors = false, warn = () => {} }) {
  if (rev.startsWith('-')) throw new UserError(`Invalid revision: ${rev}`, 2);
  if (repo && !existsSync(repo)) throw new UserError(`No such directory: ${repo}`);
  // A folder that has since been deleted still has a history.
  const { top, path: prefix } = await inRepo(repo, dir);
  const sha = await resolveCommit(top, rev);
  const { commits, sides, files, start, changes, skipped, truncated } = await collect(top, sha, prefix, since, max)
    .catch((error) => explainPartialClone(top, error));

  const kept = new Map();
  files.forEach((file, i) => { if (!file.binary) kept.set(i, kept.size); });
  const paths = files.filter((f) => !f.binary).map((f) => f.path);
  const publish = publisher(redactAuthors);
  const totals = (commit, list) => publish({
    ...commit,
    path: null,
    added: list.reduce((sum, c) => sum + c[1], 0),
    removed: list.reduce((sum, c) => sum + c[2], 0),
  });
  const shown = changes.map((list) => list.map(({ change }) => change).filter((c) => kept.has(c[0])).map((c) => [kept.get(c[0]), ...c.slice(1)]));
  const published = commits.map((c, i) => totals(c, shown[i]));
  const remote = await git(top, ['remote', 'get-url', 'origin']).then((o) => o.toString(), () => '');
  const data = {
    version: 1,
    kind: 'repo',
    repo: repoName(remote) ?? basename(top),
    rev: sha,
    dir: prefix,
    generatedAt: new Date().toISOString(),
    truncated,
    remoteUrl: normalizeRemote(remote),
    commits: published,
    sources: sides.map((c) => totals(c, c.entries.filter((e) => !e.binary).map((e) => [0, e.added, e.removed]))),
    files: paths.map((path) => ({ path })),
    start: start.filter(([i]) => kept.has(i)).map(([i, lines]) => [kept.get(i), lines]),
    changes: shown,
    skipped: { binary: files.length - kept.size, symlink: skipped.symlink.size, submodule: skipped.submodule.size },
  };
  // Only paths from this film are ever read, and only from this repository: nothing is looked up on disk.
  const ids = [...kept.keys()];
  const last = [];
  changes.forEach((list, i) => list.forEach(({ file }) => { last[file] = i; }));
  const fileFilm = async (index) => {
    if (index >= paths.length) return null;
    const path = paths[index];
    // Two files can end on the same path (one deleted, another renamed to it): end each film at its own last commit.
    const shared = paths.indexOf(path) !== paths.lastIndexOf(path);
    const end = (shared && commits[last[ids[index]]]?.hash) || sha;
    const film = (after) => buildHistory({ at: { top, path }, rev: end, since: after, publish, warn });
    // The map also shows files that did not change after --since: those are filmed without it.
    return film(since).catch((error) => {
      if (!since || !error.message.startsWith('No git history')) throw error;
      return film();
    });
  };
  return { data, fileFilm };
}
