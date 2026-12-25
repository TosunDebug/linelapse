import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { pathToFileURL } from 'node:url';

// Keep the user's git config out of every test (inherited by the code under test too).
const sandbox = mkdtempSync(join(tmpdir(), 'll-cfg-'));
const emptyConfig = join(sandbox, 'gitconfig');
writeFileSync(emptyConfig, '');
process.env.GIT_CONFIG_GLOBAL = emptyConfig;
process.env.GIT_CONFIG_NOSYSTEM = '1';
process.on('exit', () => rmSync(sandbox, { recursive: true, force: true }));

export function makeRepo(t) {
  const dir = mkdtempSync(join(tmpdir(), 'll-repo-'));
  t.after(() => rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));
  const git = (...args) => execFileSync('git', args, { cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
  git('init', '-q', '-b', 'main');
  git('config', 'user.name', 'Ada');
  git('config', 'user.email', 'ada@secret.example');
  git('config', 'core.autocrlf', 'false');
  const write = (name, content) => {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), content);
  };
  const commit = (message = 'change', ...extra) => {
    git('add', '-A');
    git('commit', '-q', '--allow-empty', '-m', message, ...extra);
  };
  return { dir, git, write, commit };
}

/** The invariant: every frame joined equals `git show`, after CRLF→LF and minus the final newline. */
export function assertFramesMatchGit(assert, repo, data) {
  assert.equal(data.frames.length, data.commits.length);
  data.commits.forEach((c, i) => {
    let expected = '';
    try {
      expected = repo.git('--literal-pathspecs', 'show', `${c.hash}:${c.path}`);
    } catch { /* deleted in this commit */ }
    expected = expected.replace(/\r\n/g, '\n').replace(/\n$/, '');
    const actual = data.frames[i].map((id) => data.lines[id].text).join('\n');
    assert.equal(actual, expected, `frame ${i} (${c.subject})`);
  });
}

export function clone(t, source, ...args) {
  const holder = makeRepo(t);
  holder.git('clone', '-q', ...args, pathToFileURL(source.dir).href, 'c');
  return { dir: join(holder.dir, 'c'), git: (...a) => holder.git('-C', 'c', ...a) };
}
