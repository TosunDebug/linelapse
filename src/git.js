import { execFile, spawn } from 'node:child_process';
import { UserError } from './errors.js';
import { childEnv, findExecutable } from './which.js';

// The -c values pin user settings that would change what we read.
const BASE = ['--no-pager', '--literal-pathspecs', '-c', 'core.quotepath=off', '-c', 'diff.algorithm=myers',
  '-c', 'diff.relative=false', '-c', 'diff.renameLimit=7000',
  // diff-tree reads the index, which would start the program named in core.fsmonitor.
  '-c', 'core.fsmonitor=false',
  // --follow builds its own diff options from the config, so -O on the command line would not reach it.
  '-c', 'diff.orderFile=/dev/null'];
// A partial clone must not reach the network behind the user's back (the protocol list covers git < 2.45).
const env = () => childEnv({ GIT_NO_LAZY_FETCH: '1', GIT_ALLOW_PROTOCOL: 'none', GIT_OPTIONAL_LOCKS: '0' });
const missing = () => new UserError('git was not found on PATH');

let executable;
function gitPath() {
  executable ??= findExecutable('git');
  if (!executable) throw missing();
  return executable;
}

export function git(cwd, args, input) {
  return new Promise((resolve, reject) => {
    const child = execFile(gitPath(), [...BASE, ...args], { cwd, env: env(), maxBuffer: 256 * 1024 * 1024, windowsHide: true }, (error, stdout, stderr) => {
      if (!error) return resolve(stdout);
      const reason = stderr.trim().split('\n')[0] || error.message.split('\n')[0];
      reject(Object.assign(new UserError(`git: ${reason}`), { gitStatus: error.code }));
    });
    if (input !== undefined) {
      child.stdin.on('error', () => {});
      child.stdin.end(input);
    }
  });
}

/**
 * Read objects through one `git cat-file --batch` process.
 * Yields, per name and in order: { type, data } (data is null when larger than `limit`) or null if missing.
 */
export async function* readBlobs(cwd, names, limit) {
  const child = spawn(gitPath(), [...BASE, 'cat-file', '--batch'], { cwd, env: env(), windowsHide: true, stdio: ['pipe', 'pipe', 'ignore'] });
  let failure;
  child.on('error', (e) => { failure = e; });
  child.stdin.on('error', () => {});
  const chunks = child.stdout[Symbol.asyncIterator]();
  let buffer = Buffer.alloc(0);
  const more = async () => {
    const { value, done } = await chunks.next();
    if (done) throw failure ?? new UserError('git cat-file ended unexpectedly');
    return value;
  };
  const take = async (size, keep) => {
    const parts = [];
    let left = size;
    while (left > 0) {
      if (!buffer.length) buffer = await more();
      const part = buffer.subarray(0, left);
      buffer = buffer.subarray(part.length);
      left -= part.length;
      if (keep) parts.push(part);
    }
    return keep ? Buffer.concat(parts) : null;
  };
  try {
    for (const name of names) {
      child.stdin.write(`${name}\n`);
      let end;
      while ((end = buffer.indexOf(10)) < 0) buffer = Buffer.concat([buffer, await more()]);
      const header = buffer.toString('utf8', 0, end);
      buffer = buffer.subarray(end + 1);
      const match = /^[0-9a-f]+ (\w+) (\d+)$/.exec(header);
      if (!match) {
        yield null;
        continue;
      }
      const size = Number(match[2]);
      const data = await take(size, size <= limit);
      await take(1, false);
      yield { type: match[1], data };
    }
  } finally {
    child.kill();
  }
}

const HOSTS = new Set(['github.com', 'gitlab.com', 'bitbucket.org']);

/** https web URL for a known forge, without credentials; anything else is null. */
export function normalizeRemote(raw) {
  const text = raw.trim();
  const scp = /^(?:[^/@:]+@)?([^/:]+):(?!\/\/)(.+)$/.exec(text);
  let url;
  try {
    url = new URL(scp ? `ssh://${scp[1]}/${scp[2]}` : text);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase();
  const path = url.pathname.replace(/\/+$/, '').replace(/\.git$/, '');
  if (!['http:', 'https:', 'ssh:', 'git:'].includes(url.protocol) || !HOSTS.has(host) || path.split('/').length < 3) return null;
  return `https://${host}${path}`;
}

/** Last path segment of any remote URL or path; the host and credentials are never part of it. */
export function repoName(raw) {
  const path = raw.trim().replace(/\\/g, '/').replace(/^[a-z][\w+.-]*:\/\/[^/]*/i, '').replace(/[?#].*$/, '')
    .replace(/\/+$/, '').replace(/\.git$/, '').replace(/\/+$/, '');
  return path.split(/[/:]/).pop() || null;
}
