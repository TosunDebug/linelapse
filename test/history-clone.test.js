import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeRepo, clone, assertFramesMatchGit } from './helpers.js';
import { buildHistory } from '../src/history.js';

const load = (repo, file, opts) => buildHistory({ file, repo: repo.dir, ...opts });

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

test('a shallow clone is not truncated when the file was born after the boundary', async (t) => {
  const r = makeRepo(t);
  for (const name of ['x', 'y', 'f']) {
    r.write(name, `${name} 1\n`);
    r.commit(name);
  }
  r.write('f', '2\n');
  r.commit('edit');
  const d = await load(clone(t, r, '--depth=3'), 'f');
  assert.equal(d.commits.length, 2);
  assert.equal(d.truncated, false);
});

test('a shallow clone does not credit a cut-off side commit with older side work', async (t) => {
  const r = makeRepo(t);
  r.write('f', 'base\n');
  r.commit('base');
  r.git('checkout', '-q', '-b', 'side');
  r.write('f', 'base\ns1\n');
  r.commit('s1');
  r.write('f', 'base\ns1\ns2\n');
  r.commit('s2');
  r.git('checkout', '-q', 'main');
  r.write('other', 'x\n');
  r.commit('main');
  r.git('merge', '-q', '--no-ff', '-m', 'merge', 'side');
  const d = await load(clone(t, r, '--depth=2'), 'f');
  assert.equal(d.lines.find((l) => l.text === 's1').src, null);
  assert.deepEqual(d.sources, []);
});
