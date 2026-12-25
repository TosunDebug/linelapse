import { existsSync, statSync } from 'node:fs';
import { basename, dirname, relative, resolve, sep } from 'node:path';
import { UserError } from './errors.js';
import { git, readBlobs, normalizeRemote, repoName } from './git.js';
import { matchLines, pairSimilar } from './diff.js';
import { detectOrigin, FOOTER_LINES } from './origin.js';
import { languageFor } from './language.js';

const MAX_BYTES = 2 * 1024 * 1024;
const FORMAT = '%x00%x01%H%x00%an%x00%ae%x00%aI%x00%s%x00%b%x00';
const LOG = ['log', '--no-show-signature', '--no-ext-diff', '--no-textconv', '--no-color', '--encoding=UTF-8',
  '--topo-order', '--raw', '--numstat', '--no-abbrev', '-z', `--format=${FORMAT}`, '-M'];

/** Find the repository and the in-repo path, even for a file that no longer exists on disk. */
async function locate(file, repoDir) {
  if (repoDir && !existsSync(repoDir)) throw new UserError(`No such directory: ${repoDir}`);
  const target = resolve(repoDir ?? process.cwd(), file);
  if (existsSync(target) && statSync(target).isDirectory()) throw new UserError(`${file} is a directory, not a file`);
  let dir = dirname(target);
  while (!existsSync(dir) && dir !== dirname(dir)) dir = dirname(dir);
  let top, prefix;
  try {
    [top, prefix = ''] = (await git(dir, ['rev-parse', '--show-toplevel', '--show-prefix'])).toString().split('\n');
  } catch (error) {
    if (error.gitStatus === undefined) throw error;
    throw new UserError(`Not inside a git work tree: ${dir}`);
  }
  return { top: resolve(top), path: prefix + relative(dir, target).split(sep).join('/') };
}

function parseLog(output) {
  const tokens = output.toString('utf8').split('\0');
  const commits = [];
  for (let i = 0; i < tokens.length; i++) {
    if (/^\x01[0-9a-f]{40,64}$/.test(tokens[i])) {
      const [authorName, authorEmail, date, subject, body] = tokens.slice(i + 1, i + 6);
      commits.push({ hash: tokens[i].slice(1), authorName, authorEmail, date, subject, body, path: null, blob: null, added: null, removed: null });
      i += 5;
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
  return commits.filter((c) => c.path !== null).reverse();
}

/** git's default log hides merges, so a conflict resolution could leave the film short of the file at rev. */
async function addFinalMerge(top, rev, commits) {
  const last = commits.at(-1);
  const atRev = await git(top, ['rev-parse', '--verify', '--quiet', `${rev}:${last.path}`]).then((o) => o.toString().trim(), () => null);
  if (atRev === last.blob) return;
  const output = await git(top, [...LOG, '--diff-merges=first-parent', '--max-count=1', rev, '--', last.path]);
  const merge = parseLog(output)[0];
  if (merge && merge.hash !== last.hash) commits.push({ ...merge, path: last.path, blob: atRev });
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
  if (!since) await addFinalMerge(top, sha, commits);
  const { kept, problem } = await readVersions(top, commits);
  if (problem) throw new UserError(`${path} ${problem}`);
  return { commits, kept, overMax };
}

/** git's own message ("lazy fetching disabled") does not say what to do. */
async function explainPartialClone(top, error) {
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
const scrub = (text) => text.replace(/[^\s<>()"',;:]+@[^\s<>()"',;:]+\.[a-z]{2,}/gi, '[email]');
const cleanBody = (body) => scrub(body.replace(FOOTER_LINES, '').replace(/^(?:[\w-]+-by:|Amp-Thread(?:-ID)?:).*(?:\n|$)/gim, '').trim()).slice(0, 2000);

export async function buildHistory({ file, repo, rev = 'HEAD', since, max = 300, redactAuthors = false, warn = () => {} }) {
  if (rev.startsWith('-')) throw new UserError(`Invalid revision: ${rev}`, 2);
  const { top, path } = await locate(file, repo);
  const sha = await git(top, ['rev-parse', '--verify', '--quiet', `${rev}^{commit}`]).then(
    (o) => o.toString().trim(),
    (error) => {
      if (error.gitStatus === undefined) throw error;
      throw new UserError(rev === 'HEAD' ? 'This repository has no commits yet' : `Unknown revision: ${rev}`);
    });
  const { commits, kept, overMax } = await collect(top, sha, path, since, max).catch((error) => explainPartialClone(top, error));
  const shallow = (await git(top, ['rev-parse', '--is-shallow-repository'])).toString().trim() === 'true';
  if (kept.length < commits.length) warn(`skipped ${commits.length - kept.length} version(s) that were binary, unreadable or over 2 MB`);

  const authors = new Map();
  const author = (name) => {
    if (!redactAuthors) return scrub(name);
    if (!authors.has(name)) authors.set(name, `Author ${authors.size + 1}`);
    return authors.get(name);
  };
  const { lines, frames } = trackLines(kept);
  const remote = await git(top, ['remote', 'get-url', 'origin']).then((o) => o.toString(), () => '');
  return {
    version: 1,
    file: path,
    repo: repoName(remote) ?? basename(top),
    language: languageFor(path),
    generatedAt: new Date().toISOString(),
    // Anything but a created file in the first frame means older commits were left out (--since, --max, skipped versions).
    truncated: overMax || shallow || !kept[0].created,
    remoteUrl: normalizeRemote(remote),
    commits: kept.map((c) => ({
      hash: c.hash,
      short: c.hash.slice(0, 7),
      subject: scrub(c.subject),
      body: cleanBody(c.body),
      author: author(c.authorName),
      date: c.date,
      path: c.path,
      origin: detectOrigin({ authorName: c.authorName, authorEmail: c.authorEmail, message: `${c.subject}\n\n${c.body}` }),
      added: c.added ?? 0,
      removed: c.removed ?? 0,
      pr: Number(/\(#(\d+)\)\s*$|^Merge pull request #(\d+)/.exec(c.subject)?.slice(1).find(Boolean)) || null,
    })),
    lines,
    frames,
  };
}
