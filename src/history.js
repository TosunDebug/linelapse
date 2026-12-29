import { existsSync, statSync } from 'node:fs';
import { availableParallelism } from 'node:os';
import { basename, dirname, relative, resolve, sep } from 'node:path';
import { UserError } from './errors.js';
import { git, readBlobs, normalizeRemote, repoName } from './git.js';
import { matchLines, pairSimilar } from './diff.js';
import { detectOrigin, FOOTER_LINES } from './origin.js';
import { languageFor } from './language.js';

const MAX_BYTES = 2 * 1024 * 1024;
// One blame per merge, and starting git costs more than the blame itself, so run one per CPU (4 to 16).
const BLAMES = Math.min(16, Math.max(4, availableParallelism()));
export const FORMAT = '%x00%x01%H%x00%P%x00%an%x00%ae%x00%aI%x00%s%x00%b%x00';
const LOG = ['log', '--no-show-signature', '--no-ext-diff', '--no-textconv', '--no-color', '--encoding=UTF-8',
  '--root', '--first-parent', '--diff-merges=first-parent', '--raw', '--numstat', '--no-abbrev', '-z', `--format=${FORMAT}`, '-M'];

export async function resolveCommit(top, rev, until) {
  if (until !== undefined) {
    const date = new Date(until + 'T23:59:59Z');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(until) || !Number.isFinite(date.getTime()) || !date.toISOString().startsWith(until)) {
      throw new UserError('Expected --until YYYY-MM-DD (UTC)', 2);
    }
  }
  const tip = await git(top, ['rev-parse', '--verify', '--quiet', `${rev}^{commit}`]).then(
    (o) => o.toString().trim(),
    (error) => {
      if (error.gitStatus === undefined) throw error;
      throw new UserError(rev === 'HEAD' ? 'This repository has no commits yet' : `Unknown revision: ${rev}`);
    });
  if (until === undefined) return tip;
  // Pin the tip first. Filtering only the log would let later renames change the path type.
  const selected = await git(top, ['rev-list', '--first-parent', '-1', `--until=${until}T23:59:59Z`, tip, '--']);
  const sha = selected.toString().trim();
  if (!sha) throw new UserError(`No git history through ${until} UTC`);
  return sha;
}

export async function topLevel(dir) {
  try {
    const [top, prefix = ''] = (await git(dir, ['rev-parse', '--show-toplevel', '--show-prefix'])).toString().split('\n');
    return { top: resolve(top), prefix };
  } catch (error) {
    if (error.gitStatus === undefined) throw error;
    throw new UserError(`Not inside a git work tree: ${dir}`);
  }
}

/** Find the repository and the in-repo path, even for a file that no longer exists on disk. */
async function locate(file, repoDir) {
  if (repoDir && !existsSync(repoDir)) throw new UserError(`No such directory: ${repoDir}`);
  const target = resolve(repoDir ?? process.cwd(), file);
  if (existsSync(target) && statSync(target).isDirectory()) throw new UserError(`${file} is a directory, not a file`);
  let dir = dirname(target);
  while (!existsSync(dir) && dir !== dirname(dir)) dir = dirname(dir);
  const { top, prefix } = await topLevel(dir);
  return { top, path: prefix + relative(dir, target).split(sep).join('/') };
}

function parseLog(output, film = true) {
  const tokens = output.toString('utf8').split('\0');
  const commits = [];
  for (let i = 0; i < tokens.length; i++) {
    if (/^\x01[0-9a-f]{40,64}$/.test(tokens[i])) {
      const [parents, authorName, authorEmail, date, subject, body] = tokens.slice(i + 1, i + 7);
      commits.push({ hash: tokens[i].slice(1), parents: parents ? parents.split(' ') : [], authorName, authorEmail, date, subject, body, path: null, blob: null, added: null, removed: null });
      i += 6;
      continue;
    }
    const commit = commits.at(-1);
    const token = tokens[i].replace(/^\n+/, '');
    const stat = /^(\d+|-)\t(\d+|-)\t([\s\S]*)$/.exec(token);
    if (token.startsWith(':')) {
      const [, , , blob, status] = token.split(' ');
      if (/^[RC]/.test(status)) i++;
      commit.path = tokens[++i];
      commit.created = status === 'A';
      commit.blob = status === 'D' ? null : blob;
    } else if (stat) {
      commit.added = Number(stat[1]) || 0;
      commit.removed = Number(stat[2]) || 0;
      if (!stat[3]) i += 2;
    }
  }
  return film ? commits.filter((c) => c.path !== null).reverse() : commits;
}

async function readVersions(top, commits) {
  const blobs = readBlobs(top, commits.filter((c) => c.blob).map((c) => c.blob), MAX_BYTES);
  const kept = [];
  let problem = null;
  for (const commit of commits) {
    problem = null;
    let text = '';
    if (commit.blob) {
      const object = (await blobs.next()).value;
      if (object?.type !== 'blob') problem = 'is not a readable file';
      else if (!object.data) problem = 'is larger than 2 MB';
      else if (object.data.includes(0)) problem = 'is a binary file';
      else text = object.data.toString('utf8').replace(/\r\n/g, '\n');
    }
    if (!problem) kept.push({ ...commit, text: text === '' ? [] : text.replace(/\n$/, '').split('\n') });
  }
  await blobs.return();
  return { kept, problem };
}

async function collect(top, sha, path, since, max) {
  const range = since ? [`--since=${since}`] : [];
  const output = await git(top, [...LOG, '--follow', `--max-count=${max + 1}`, ...range, sha, '--', path]);
  let commits = parseLog(output);
  if (!commits.length) throw new UserError(`No git history for ${path}${since ? ` since ${since}` : ''}`);
  const overMax = commits.length > max;
  if (overMax) commits = commits.slice(-max);
  const { kept, problem } = await readVersions(top, commits);
  if (problem) throw new UserError(`${path} ${problem}`);
  const tracked = trackLines(kept);
  const sides = await creditMergedLines(top, kept, tracked);
  return { commits, kept, overMax, ...tracked, sides };
}

/** For each line of a merge's version, the side-branch commit that wrote it (null: not from a side branch). */
async function blameSide(top, merge) {
  const output = await git(top, ['blame', '--porcelain', '--root', '--no-ignore-revs-file', '--no-textconv',
    merge.hash, `^${merge.hash}^1`, '--', merge.path]);
  const lines = [];
  const files = new Map();
  const outside = new Set([merge.hash]);
  let hash;
  for (const row of output.toString('utf8').split('\n')) {
    const head = /^([0-9a-f]{40,64}) \d+ (\d+)/.exec(row);
    if (head) {
      hash = head[1];
      lines[head[2] - 1] = hash;
    } else if (row === 'boundary') outside.add(hash);
    else if (row.startsWith('filename ')) {
      const name = row.slice(9);
      files.set(hash, name.startsWith('"') ? JSON.parse(name) : name);
    }
  }
  return lines.map((h) => (outside.has(h) ? null : { hash: h, path: files.get(h) }));
}

/** Set line.src for lines that a merge brought in, and return the commits it points at. */
async function creditMergedLines(top, versions, { lines, frames }) {
  for (const line of lines) line.src = null;
  const queue = versions.map((version, index) => ({ version, index }))
    .filter(({ version, index }) => version.parents.length > 1 && frames[index].some((id) => lines[id].born === index));
  const credits = [];
  const worker = async () => {
    for (let job; (job = queue.shift());) {
      const writers = await blameSide(top, job.version);
      frames[job.index].forEach((id, row) => {
        if (lines[id].born === job.index && writers[row]) credits.push({ id, ...writers[row] });
      });
    }
  };
  await Promise.all(Array.from({ length: BLAMES }, worker));
  if (!credits.length) return [];

  const paths = new Map(credits.sort((a, b) => a.id - b.id).map((c) => [c.hash, c.path]));
  const output = await git(top, ['log', '--no-walk=unsorted', '--stdin', '--no-show-signature', '--encoding=UTF-8', '-z', `--format=${FORMAT}`],
    [...paths.keys()].join('\n'));
  let commits = parseLog(output, false).map((c) => ({ ...c, path: paths.get(c.hash) }));
  // In a shallow clone a parentless side commit is where history was cut, not who wrote the line.
  if (await isShallow(top)) commits = commits.filter((c) => c.parents.length);
  const byHash = new Map(commits.map((c) => [c.hash, c]));
  const sources = [...paths.keys()].map((hash) => byHash.get(hash)).filter(Boolean);
  const index = new Map(sources.map((c, i) => [c.hash, i]));
  for (const { id, hash } of credits) lines[id].src = index.get(hash) ?? null;
  return sources;
}

export const isShallow = async (top) => (await git(top, ['rev-parse', '--is-shallow-repository'])).toString().trim() === 'true';

/** git's own message ("lazy fetching disabled") does not say what to do. */
export async function explainPartialClone(top, error) {
  if (error.gitStatus === undefined && !/not a readable file/.test(error.message)) throw error;
  const partial = await git(top, ['config', '--get-regexp', '^remote\\..*\\.promisor$']).then(() => true, () => false);
  if (!partial) throw error;
  throw new UserError('This is a partial clone and some versions of the file are not on this computer. Run `git fetch --refetch --no-filter` and try again.');
}

/** Assign every line a permanent id across versions. */
function trackLines(versions) {
  const lines = [];
  const frames = [];
  let previous = [];
  let previousText = [];
  versions.forEach(({ text }, index) => {
    const frame = new Array(text.length);
    let i = 0;
    let j = 0;
    for (const [x, y] of [...matchLines(previousText, text), [previousText.length, text.length]]) {
      const from = new Map(pairSimilar(previousText.slice(i, x), text.slice(j, y)).map(([r, a]) => [j + a, previous[i + r]]));
      for (; i < x; i++) lines[previous[i]].died = index;
      for (; j < y; j++) frame[j] = lines.push({ text: text[j], born: index, died: null, from: from.get(j) ?? null }) - 1;
      if (x < previousText.length) frame[y] = previous[x];
      i = x + 1;
      j = y + 1;
    }
    frames.push(frame);
    previous = frame;
    previousText = text;
  });
  return { lines, frames };
}

// Addresses never leave this process; trailer lines are signatures, not message.
const scrub = (text) => text.replace(/[^\s<>()",;:@]+@[^\s<>()"',;:@]+\.[a-z]{2,}/gi, (m) => (m.startsWith("'") ? "'[email]" : '[email]'));
const cleanBody = (body) => scrub(body.replace(FOOTER_LINES, '').replace(/^(?:[\w-]+-by:|Amp-Thread(?:-ID)?:).*(?:\n|$)/gim, '').trim()).slice(0, 2000);

/** The commit as it leaves this process. One publisher keeps one "Author N" numbering. */
export function publisher(redactAuthors, redactMessages = false) {
  const authors = new Map();
  const author = (name) => {
    if (!redactAuthors) return scrub(name);
    if (!authors.has(name)) authors.set(name, `Author ${authors.size + 1}`);
    return authors.get(name);
  };
  return (c) => ({
    hash: c.hash,
    short: c.hash.slice(0, 7),
    subject: redactMessages ? `Commit ${c.hash.slice(0, 7)}` : scrub(c.subject),
    body: redactMessages ? '' : cleanBody(c.body),
    author: author(c.authorName),
    date: c.date,
    path: c.path,
    origin: detectOrigin({ authorName: c.authorName, authorEmail: c.authorEmail, message: `${c.subject}\n\n${c.body}` }),
    added: c.added ?? 0,
    removed: c.removed ?? 0,
    pr: redactMessages ? null : Number(/\(#(\d+)\)\s*$|^Merge pull request #(\d+)/.exec(c.subject)?.slice(1).find(Boolean)) || null,
  });
}

// `at` ({ top, path }) skips looking the file up on disk.
export async function buildHistory({ file, repo, at, rev = 'HEAD', since, until, max = 300, redactAuthors = false, redactMessages = false, publish = publisher(redactAuthors, redactMessages), warn = () => {} }) {
  if (rev.startsWith('-')) throw new UserError(`Invalid revision: ${rev}`, 2);
  const { top, path } = at ?? await locate(file, repo);
  const sha = await resolveCommit(top, rev, until);
  const { commits, kept, overMax, lines, frames, sides } = await collect(top, sha, path, since, max).catch((error) => explainPartialClone(top, error));
  // A parentless first frame in a shallow clone is the cut, even though git shows the file as created there.
  const cut = !kept[0].parents.length && await isShallow(top);
  if (kept.length < commits.length) warn(`skipped ${commits.length - kept.length} version(s) that were binary, unreadable or over 2 MB`);

  const remote = await git(top, ['remote', 'get-url', 'origin']).then((o) => o.toString(), () => '');
  return {
    version: 1,
    file: path,
    repo: repoName(remote) ?? basename(top),
    language: languageFor(path),
    generatedAt: new Date().toISOString(),
    // Anything but a created file in the first frame means older commits were left out (--since, --max, skipped versions).
    truncated: overMax || cut || !kept[0].created,
    remoteUrl: normalizeRemote(remote),
    commits: kept.map(publish),
    sources: sides.map(publish),
    lines,
    frames,
  };
}
