import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rmSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { makeRepo, assertFramesMatchGit } from './helpers.js';
import { buildHistory } from '../src/history.js';

const load = (repo, file, opts = {}) => buildHistory({ file, repo: repo.dir, ...opts });

test('rename is followed and unchanged lines keep their id', async (t) => {
  const r = makeRepo(t);
  r.write('old.js', 'const a = 1;\nconst b = 2;\nconst c = 3;\nconst d = 4;\n');
  r.commit('add');
  r.git('mv', 'old.js', 'new.js');
  r.commit('rename');
  r.write('new.js', 'const a = 1;\nconst b = 20;\nconst c = 3;\nconst d = 4;\n');
  r.commit('edit (#42)');
  const d = await load(r, 'new.js');
  assert.deepEqual(d.commits.map((c) => c.path), ['old.js', 'new.js', 'new.js']);
  assert.deepEqual(d.frames[0], d.frames[1]);
  const changed = d.lines[d.frames[2][1]];
  assert.equal(changed.from, d.frames[0][1]);
  assert.equal(d.lines[d.frames[0][1]].died, 2);
  assert.equal(d.frames[2][0], d.frames[0][0]);
  assert.deepEqual([d.commits[2].added, d.commits[2].removed, d.commits[2].pr], [1, 1, 42]);
  assert.equal(d.language, 'javascript');
  assertFramesMatchGit(assert, r, d);
});

test('unrelated replacement gets no from link', async (t) => {
  const r = makeRepo(t);
  r.write('a.txt', 'keep\nalpha beta gamma\n');
  r.commit();
  r.write('a.txt', 'keep\nzzz = 9;\n');
  r.commit();
  const d = await load(r, 'a.txt');
  assert.equal(d.lines[d.frames[1][1]].from, null);
});

test('delete then re-create', async (t) => {
  const r = makeRepo(t);
  r.write('a.txt', 'one\ntwo\n');
  r.commit('add');
  rmSync(join(r.dir, 'a.txt'));
  r.commit('delete');
  r.write('a.txt', 'one\nthree\n');
  r.commit('again');
  const d = await load(r, 'a.txt');
  assert.deepEqual(d.frames.map((f) => f.length), [2, 0, 2]);
  assertFramesMatchGit(assert, r, d);
});

test('CRLF is normalised, final newline adds no line, empty file has no lines', async (t) => {
  const r = makeRepo(t);
  r.write('a.txt', '');
  r.commit('empty');
  r.write('a.txt', 'x\r\ny\r\n');
  r.commit('crlf');
  r.write('a.txt', 'x\ny\n\n');
  r.commit('lf plus blank');
  r.write('a.txt', 'x\ny');
  r.commit('no eol');
  const d = await load(r, 'a.txt');
  assert.deepEqual(d.frames.map((f) => f.length), [0, 2, 3, 2]);
  assert.deepEqual(d.frames[1], d.frames[2].slice(0, 2));
  assertFramesMatchGit(assert, r, d);
});

for (const name of ['dir with space/şçğ ü 文件.py', '-weird.txt', 'a[1].txt']) {
  test(`odd file name: ${name}`, async (t) => {
    const r = makeRepo(t);
    r.write(name, 'héllo ✓\n');
    r.commit('ünï');
    const d = await load(r, name);
    assert.equal(d.file, name);
    assert.equal(d.commits[0].subject, 'ünï');
    assertFramesMatchGit(assert, r, d);
  });
}

test('max keeps the newest commits and marks truncated', async (t) => {
  const r = makeRepo(t);
  for (let i = 1; i <= 5; i++) {
    r.write('a.txt', `v${i}\n`);
    r.commit(`c${i}`);
  }
  const d = await load(r, 'a.txt', { max: 2 });
  assert.equal(d.truncated, true);
  assert.deepEqual(d.commits.map((c) => c.subject), ['c4', 'c5']);
  assert.equal((await load(r, 'a.txt', { max: 5 })).truncated, false);
});

test('a conflict-resolving merge still ends on the content at rev', async (t) => {
  const r = makeRepo(t);
  r.write('f', '1\n2\n3\n');
  r.commit('base');
  r.git('checkout', '-q', '-b', 'side');
  r.write('f', '1\nS\n3\n');
  r.commit('side');
  r.git('checkout', '-q', 'main');
  r.write('f', '1\nM\n3\n');
  r.commit('main');
  assert.throws(() => r.git('merge', 'side'));
  r.write('f', '1\nRESOLVED\n3\n');
  r.commit('merge');
  const d = await load(r, 'f');
  assert.equal(d.commits.at(-1).subject, 'merge');
  assertFramesMatchGit(assert, r, d);
});

test('seeded random edits keep every frame equal to git show', async (t) => {
  const r = makeRepo(t);
  let seed = 1234;
  const rnd = (n) => (seed = (seed * 48271) % 2147483647) % n;
  const pool = ['', '  }', 'return x;', 'let y = 2;', 'const z = y + 1;', '// ✓ note', '</script>', '$& $1'];
  let lines = [];
  let name = 'f.js';
  for (let i = 0; i < 40; i++) {
    for (let k = rnd(6) + 1; k > 0; k--) {
      const at = rnd(lines.length + 1);
      const op = rnd(3);
      if (op === 0) lines.splice(at, 0, `${pool[rnd(pool.length)]}${rnd(3) ? '' : i}`);
      else if (op === 1) lines.splice(at, rnd(4));
      else if (at < lines.length) lines[at] += ` // ${i}`;
    }
    if (i === 20) {
      r.git('mv', name, 'g.js');
      name = 'g.js';
    }
    r.write(name, lines.join('\n') + (rnd(4) ? '\n' : ''));
    r.commit(`r${i}`);
  }
  const d = await load(r, name);
  assertFramesMatchGit(assert, r, d);
  d.lines.forEach((l, id) => {
    d.frames.forEach((f, i) => assert.equal(f.includes(id), i >= l.born && (l.died === null || i < l.died)));
    if (l.from !== null) assert.equal(d.lines[l.from].died, l.born);
  });
});

test('no e-mail reaches the data, signatures are stripped, authors redactable', async (t) => {
  const r = makeRepo(t);
  r.git('config', 'user.name', 'who@name.example');
  r.write('a', '1\n');
  r.commit('ping bob@corp.example', '-m', 'Body mail eve@corp.example\n\nSigned-off-by: Ada <ada@secret.example>\nCo-authored-by: Claude <noreply@anthropic.com>');
  r.git('remote', 'add', 'origin', 'https://user:tok3n@github.com/o/r.git');
  const d = await load(r, 'a');
  assert.doesNotMatch(JSON.stringify(d), /@[a-z]+\.example|noreply@|tok3n|Signed-off|Co-authored-by:/i);
  assert.equal(d.remoteUrl, 'https://github.com/o/r');
  assert.equal(d.commits[0].origin.name, 'Claude');
  assert.equal(d.commits[0].short, d.commits[0].hash.slice(0, 7));
  assert.equal((await load(r, 'a', { redactAuthors: true })).commits[0].author, 'Author 1');
});

test('footer lines are stripped from the body, prose stays; repo name comes from the remote', async (t) => {
  const r = makeRepo(t);
  r.write('a', '1\n');
  r.commit('squash (#7)', '-m', 'Text generated by Claude Code stays.\n\n_Generated by [Claude Code](https://claude.ai/code)_');
  assert.notEqual((await load(r, 'a')).repo, 'proj');
  r.git('remote', 'add', 'origin', 'https://u:p@git.corp.example/team/proj.git');
  const d = await load(r, 'a');
  assert.equal(d.commits[0].body, 'Text generated by Claude Code stays.');
  assert.equal(d.commits[0].origin.name, 'Claude');
  assert.equal(d.repo, 'proj');
});

test('clear errors', async (t) => {
  const r = makeRepo(t);
  r.write('bin', Buffer.from([1, 0, 2]));
  r.write('big', 'x'.repeat(2 * 1024 * 1024 + 1));
  r.write('sub/a', '1\n');
  r.commit();
  await assert.rejects(load(r, 'bin'), /binary/);
  await assert.rejects(load(r, 'big'), /2 MB/);
  await assert.rejects(load(r, 'nope'), /No git history/);
  await assert.rejects(load(r, 'sub'), /directory/);
  await assert.rejects(load(r, 'sub/a', { rev: '--output=x' }), /Invalid revision/);
  await assert.rejects(load(r, 'sub/a', { rev: 'nosuch' }), /Unknown revision/);
});

test('an old binary version is skipped, not fatal', async (t) => {
  const r = makeRepo(t);
  r.write('a', Buffer.from([0, 1]));
  r.commit('bin');
  r.write('a', 'text\n');
  r.commit('text');
  const d = await load(r, 'a');
  assert.deepEqual(d.commits.map((c) => c.subject), ['text']);
  assert.equal(d.skipped, undefined);
});

function clone(t, r, ...args) {
  const holder = makeRepo(t);
  holder.git('clone', '-q', ...args, pathToFileURL(r.dir).href, 'c');
  const dir = join(holder.dir, 'c');
  return { dir, git: (...a) => holder.git('-C', 'c', ...a) };
}

function threeVersions(t) {
  const r = makeRepo(t);
  for (const v of [1, 2, 3]) {
    r.write('f', `v${v}\n`);
    r.commit(`c${v}`);
  }
  return r;
}

test('a partial clone says how to fix it, and the fix works', async (t) => {
  const r = threeVersions(t);
  r.git('config', 'uploadpack.allowFilter', 'true');
  const c = clone(t, r, '--filter=blob:none');
  await assert.rejects(load(c, 'f'), /partial clone.*git fetch --refetch --no-filter/);
  c.git('fetch', '-q', '--refetch', '--no-filter');
  const d = await load(c, 'f');
  assert.equal(d.commits.length, 3);
  assertFramesMatchGit(assert, c, d);
});

test('a shallow clone is reported as truncated', async (t) => {
  const c = clone(t, threeVersions(t), '--depth=2');
  const d = await load(c, 'f');
  assert.equal(d.truncated, true);
  assert.equal(d.commits.length, 2);
});

test('a film that starts after the file was created is truncated', async (t) => {
  const r = makeRepo(t);
  r.write('a.txt', 'one\n');
  process.env.GIT_COMMITTER_DATE = '2020-01-01T00:00:00Z';
  r.commit('old');
  delete process.env.GIT_COMMITTER_DATE;
  r.write('a.txt', 'one\ntwo\n');
  r.commit('new');
  const cut = await load(r, 'a.txt', { since: '2021-01-01' });
  assert.equal(cut.commits.length, 1);
  assert.equal(cut.truncated, true);
  assert.equal((await load(r, 'a.txt', { since: '2000-01-01' })).truncated, false);
});
