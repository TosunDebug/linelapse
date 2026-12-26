import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { request } from 'node:http';
import { rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeRepo, clone } from './helpers.js';
import { buildRepo } from '../src/repo.js';
import { startServer } from '../src/server.js';

const bin = fileURLToPath(new URL('../bin/linelapse.js', import.meta.url));
const load = async (repo, opts) => (await buildRepo({ repo: repo.dir, ...opts })).data;
const nl = (...lines) => lines.map((l) => `${l}\n`).join('');
const AGENT = ['-m', 'Co-authored-by: Claude <noreply@anthropic.com>'];

const lengths = new Map();

/** Line count per regular text file at a commit, as git itself has it. */
function truth(r, hash, dir) {
  const out = new Map();
  for (const row of r.git('--literal-pathspecs', 'ls-tree', '-r', '-z', hash, ...(dir ? ['--', dir] : [])).split('\0').filter(Boolean)) {
    const tab = row.indexOf('\t');
    const [mode, , oid] = row.slice(0, tab).split(' ');
    if (!mode.startsWith('100')) continue;
    if (!lengths.has(oid)) {
      const body = execFileSync('git', ['cat-file', 'blob', oid], { cwd: r.dir, maxBuffer: 1 << 26 });
      const text = body.toString('utf8');
      lengths.set(oid, body.includes(0) ? null : text ? text.replace(/\n$/, '').split('\n').length : 0);
    }
    if (lengths.get(oid) !== null) out.set(row.slice(tab + 1), lengths.get(oid));
  }
  return out;
}

/** Replay start + changes and compare with git after every commit (by path history, so renames are applied). */
function assertCounts(r, d, dir) {
  const count = new Map(d.start);
  const seen = d.changes.map((list, i) => {
    for (const [file, added, removed, after] of list) {
      const before = count.get(file) ?? 0;
      if (after === null) count.delete(file);
      else {
        assert.equal(after, before + added - removed, `${d.commits[i].subject}: ${d.files[file].path}`);
        count.set(file, after);
      }
    }
    return [...count.values()].sort((a, b) => a - b);
  });
  d.commits.forEach((c, i) => {
    assert.deepEqual(seen[i], [...truth(r, c.hash, dir).values()].sort((a, b) => a - b), `commit ${i} ${c.subject}`);
  });
  const last = truth(r, d.commits.at(-1).hash, dir);
  assert.deepEqual(new Map([...count].map(([file, n]) => [d.files[file].path, n])), last);
}

const index = (d, path) => d.files.findIndex((f) => f.path === path);
const change = (d, subject, path) => d.changes[d.commits.findIndex((c) => c.subject === subject)].find((c) => c[0] === index(d, path));

test('counts, rename keeps the index, delete and re-create, no source or e-mail in the output', async (t) => {
  const r = makeRepo(t);
  r.write('a b/ünï çode.txt', nl('SECRET_ONE', '2', '3', '4'));
  r.write('gone.txt', nl('SECRET_GONE'));
  r.commit('add by x@corp.com');
  r.git('mv', 'a b/ünï çode.txt', 'moved.txt');
  r.commit('rename');
  r.write('moved.txt', nl('SECRET_ONE', '2', '3', '4', '5'));
  rmSync(join(r.dir, 'gone.txt'));
  r.commit('delete');
  r.write('gone.txt', 'no newline\nat end');
  r.commit('again', ...AGENT);
  const d = await load(r);
  assert.equal(d.kind, 'repo');
  assert.equal(d.truncated, false);
  assert.deepEqual(d.start, []);
  assert.deepEqual(d.files.map((f) => f.path).sort(), ['gone.txt', 'moved.txt']);
  assert.deepEqual(change(d, 'rename', 'moved.txt').slice(1), [0, 0, 4]);
  assert.deepEqual(change(d, 'delete', 'gone.txt').slice(1), [0, 1, null]);
  assert.deepEqual(change(d, 'again', 'gone.txt').slice(1), [2, 0, 2]);
  assert.equal(d.commits[3].origin.name, 'Claude');
  assert.deepEqual([d.commits[0].added, d.commits[2].added, d.commits[2].removed], [5, 1, 1]);
  assertCounts(r, d);
  const json = JSON.stringify(d);
  assert.doesNotMatch(json, /SECRET|secret\.example|corp\.com/);
  assert.equal((await load(r, { redactAuthors: true })).commits[0].author, 'Author 1');
});

test('binary files, symlinks and submodules are left out and counted', async (t) => {
  const r = makeRepo(t);
  r.write('a.txt', 'a\n');
  r.write('img.bin', Buffer.from([0, 1, 2]));
  r.write('turns.bin', 'text first\n');
  r.commit('add');
  const blob = r.git('rev-parse', 'HEAD:a.txt').trim();
  r.git('update-index', '--add', '--cacheinfo', `120000,${blob},link`);
  r.git('update-index', '--add', '--cacheinfo', `160000,${r.git('rev-parse', 'HEAD').trim()},vendor`);
  r.git('commit', '-q', '-m', 'link and submodule');
  r.write('turns.bin', Buffer.from([0, 9]));
  r.git('add', 'turns.bin');
  r.git('commit', '-q', '-m', 'binary now');
  const d = await load(r);
  assert.deepEqual(d.files.map((f) => f.path), ['a.txt']);
  assert.deepEqual(d.skipped, { binary: 2, symlink: 1, submodule: 1 });
  assert.equal(d.commits.length, 3);
  assert.deepEqual(d.changes.slice(1), [[], []]);
});

test('paths with newlines and tabs', async (t) => {
  const r = makeRepo(t);
  r.write('a', 'one\ntwo\n');
  r.commit('add');
  const blob = r.git('rev-parse', 'HEAD:a').trim();
  r.git('-c', 'core.protectNTFS=false', 'update-index', '--add', '--cacheinfo', `100644,${blob},line\nbreak\there`);
  r.git('-c', 'core.protectNTFS=false', 'commit', '-q', '-m', 'odd');
  const d = await load(r);
  assert.deepEqual(d.files.map((f) => f.path), ['a', 'line\nbreak\there']);
  assert.deepEqual(d.changes[1], [[1, 2, 0, 2]]);
});

test('a merge credits side commits by their share of added lines', async (t) => {
  const r = makeRepo(t);
  r.write('f', nl('a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'));
  r.write('old', nl('1', '2', '3', '4', '5'));
  r.commit('base');
  r.git('checkout', '-q', '-b', 'side');
  r.write('f', nl('s1', 's2', 's3', 'a', 'b', 'c', 'd', 'e', 'f', 'g', 'h'));
  r.commit('agent', ...AGENT);
  r.write('f', nl('s1', 's2', 's3', 'a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 't1'));
  r.commit('human');
  r.write('old', nl('1', '2', '3', '4', '5', '6'));
  r.commit('before rename');
  r.git('mv', 'old', 'new');
  r.commit('side rename');
  r.git('checkout', '-q', 'main');
  r.write('other', 'x\n');
  r.commit('main');
  r.git('merge', '-q', '--no-ff', '-m', 'merge', 'side');
  const d = await load(r);
  assert.deepEqual(d.commits.map((c) => c.subject), ['base', 'main', 'merge']);
  const by = (path) => change(d, 'merge', path)[4].map(([source, n]) => [d.sources[source].subject, n]).sort();
  assert.deepEqual(by('f'), [['agent', 3], ['human', 1]]);
  assert.deepEqual(by('new'), [['before rename', 1]]);
  assert.equal(d.sources.find((s) => s.subject === 'agent').origin.name, 'Claude');
  assert.equal(change(d, 'base', 'f')[4], undefined);
  assertCounts(r, d);
});

test('--max, --since and shallow clones start with the files that already existed', async (t) => {
  const r = makeRepo(t);
  r.write('a', nl('1', '2'));
  r.write('b', nl('1'));
  r.write('bin', Buffer.from([0]));
  process.env.GIT_COMMITTER_DATE = '2020-01-01T00:00:00Z';
  r.commit('old');
  delete process.env.GIT_COMMITTER_DATE;
  r.write('a', nl('1', '2', '3'));
  r.commit('mid');
  r.write('c', nl('1'));
  r.commit('new');
  for (const opts of [{ max: 2 }, { since: '2021-01-01' }]) {
    const d = await load(r, opts);
    assert.equal(d.truncated, true);
    assert.deepEqual(d.commits.map((c) => c.subject), ['mid', 'new']);
    assert.deepEqual(d.start.map(([i, n]) => [d.files[i].path, n]).sort(), [['a', 2], ['b', 1]]);
    assert.equal(d.skipped.binary, 1);
    assertCounts(r, d);
  }
  assert.equal((await load(r, { max: 3 })).truncated, false);
  const c = clone(t, r, '--depth=2');
  const d = await load(c);
  assert.equal(d.truncated, true);
  assert.deepEqual(d.changes[0], []);
  assert.deepEqual(d.start.map(([i, n]) => [d.files[i].path, n]).sort(), [['a', 3], ['b', 1]]);
  assertCounts(c, d);
});

test('single commit, empty repository, partial clone, bad revision', async (t) => {
  const empty = makeRepo(t);
  await assert.rejects(load(empty), /no commits yet/);
  await assert.rejects(load(empty, { rev: '-x' }), /Invalid revision/);
  empty.write('a', '1\n');
  empty.commit('only');
  const one = await load(empty);
  assert.deepEqual([one.commits.length, one.changes], [1, [[[0, 1, 0, 1]]]]);
  empty.write('a', '2\n');
  empty.commit('two');
  empty.git('config', 'uploadpack.allowFilter', 'true');
  await assert.rejects(load(clone(t, empty, '--filter=blob:none')), /partial clone.*refetch/);
});

test('a folder film holds only that folder', async (t) => {
  const r = makeRepo(t);
  r.write('src/a', '1\n');
  r.write('doc/x', '1\n');
  r.commit('add');
  r.write('doc/x', '2\n');
  r.commit('doc only');
  r.write('src/a', '1\n2\n');
  r.commit('src');
  const d = await load(r, { dir: 'src' });
  assert.equal(d.dir, 'src');
  assert.deepEqual(d.commits.map((c) => c.subject), ['add', 'src']);
  assert.deepEqual(d.files, [{ path: 'src/a' }]);
  assert.equal(d.truncated, false);
  assertCounts(r, d, 'src');
  await assert.rejects(load(r, { dir: 'nothing' }), /No git history for nothing/);
  r.write('untracked/u', 'u\n');
  await assert.rejects(load(r, { dir: 'untracked' }), /No git history for untracked/);
});

test('programs named in the repository config or attributes never run', async (t) => {
  const r = makeRepo(t);
  r.write('.gitattributes', '*.x diff=evil\n');
  r.write('a.x', '1\n');
  r.commit('add');
  r.write('a.x', '1\n2\n');
  r.commit('edit');
  const marker = join(r.dir, '.git', 'ran');
  const hook = join(r.dir, '.git', 'evil.sh');
  writeFileSync(hook, `#!/bin/sh\ntouch "${marker.replace(/\\/g, '/')}"\n`, { mode: 0o755 });
  const command = `sh "${hook.replace(/\\/g, '/')}"`;
  for (const key of ['diff.external', 'diff.evil.command', 'diff.evil.textconv', 'core.fsmonitor']) r.git('config', key, command);
  r.git('config', 'log.follow', 'true');
  r.git('config', 'log.showSignature', 'true');
  await load(r);
  await load(r, { max: 1 });
  assert.throws(() => execFileSync('sh', ['-c', `test -e "${marker.replace(/\\/g, '/')}"`], { stdio: 'ignore' }));
});

/** Random history: edits, renames, deletes, re-creations, branches, merges, back-merges. */
function grow(r, seed) {
  const rnd = (n) => (seed = (seed * 48271) % 2147483647) % n;
  let serial = 0;
  const fresh = () => `line ${serial++}\n`;
  const names = ['a', 'b', 'd/c', 'd/e f', 'ğ', 'h', 'i'];
  const tracked = () => r.git('ls-files', '-z').split('\0').filter(Boolean);
  const act = (subject) => {
    for (let k = rnd(3) + 1; k > 0; k--) {
      const files = tracked();
      const free = names.filter((n) => !files.includes(n));
      const file = files[rnd(files.length || 1)];
      const op = rnd(8);
      if (free.length && (!file || op === 0)) r.write(free[rnd(free.length)], Array.from({ length: rnd(8) }, fresh).join(''));
      else if (op === 1 && free.length) r.git('mv', file, free[rnd(free.length)]);
      else if (op === 2) r.git('rm', '-qf', file);
      else {
        const lines = r.git('show', `:${file}`).split(/(?<=\n)/).filter(Boolean);
        if (rnd(3) === 0) lines.splice(rnd(lines.length + 1), rnd(3));
        lines.splice(rnd(lines.length + 1), rnd(2), fresh(), fresh());
        r.write(file, rnd(5) === 0 ? lines.join('').replace(/\n$/, '') : lines.join(''));
      }
      r.git('add', '-A');
    }
    r.commit(subject);
  };
  const merge = (name) => {
    try {
      r.git('merge', '--no-ff', '-m', `merge ${name}`, name);
    } catch {
      r.commit(`resolve ${name}`);
    }
  };
  r.write('a', Array.from({ length: 12 }, fresh).join(''));
  r.write('d/c', Array.from({ length: 12 }, fresh).join(''));
  r.commit('base');
  for (let round = 0; round < 5; round++) {
    const side = `side${round}`;
    r.git('checkout', '-q', '-b', side);
    for (let i = rnd(3); i >= 0; i--) act(`${side} ${i}`);
    r.git('checkout', '-q', 'main');
    if (rnd(2)) act(`main ${round}`);
    if (rnd(3) === 0) {
      r.git('checkout', '-q', side);
      merge('main');
      act(`${side} after back-merge`);
      r.git('checkout', '-q', 'main');
    }
    merge(side);
    act(`after ${side}`);
  }
}

describe('random histories agree with git at every commit', { concurrency: true }, () => {
  for (const seed of [7, 2024, 90001]) {
    test(`seed ${seed}`, async (t) => {
      const r = makeRepo(t);
      grow(r, seed);
      const d = await load(r);
      assertCounts(r, d);
      assertCounts(r, await load(r, { max: 5 }));
      assertCounts(r, await load(r, { dir: 'd' }), 'd');
      // Ending the film at a commit gives that commit's paths: path by path against git (one seed, it is slow).
      for (const { hash } of seed === 90001 ? d.commits : []) {
        const at = await load(r, { rev: hash });
        const count = new Map(at.start);
        for (const [file, , , after] of at.changes.flat()) after === null ? count.delete(file) : count.set(file, after);
        const ours = new Map([...count].map(([file, n]) => [at.files[file].path, n]));
        const theirs = new Map(ours.size ? [...ours.keys()].map((path) => [path, r.git('--literal-pathspecs', 'show', `${hash}:${path}`).replace(/\n$/, '')]).map(([path, text]) => [path, text ? text.split('\n').length : 0]) : []);
        assert.deepEqual(ours, theirs, hash);
        assert.equal(ours.size, truth(r, hash).size, hash);
      }
      const credits = d.changes.flat().filter((c) => c[4]);
      assert.ok(credits.length > 0);
      for (const [, added, , , by] of credits) assert.ok(by.reduce((sum, [, n]) => sum + n, 0) <= added);
    });
  }
});

test('CLI: no argument and a folder give the repository film; no screen yet', (t) => {
  const r = makeRepo(t);
  r.write('src/a', '1\n');
  r.write('b', '1\n');
  r.commit('add');
  const run = (cwd, ...args) => spawnSync(process.execPath, [bin, ...args], { cwd, encoding: 'utf8' });
  const all = JSON.parse(run(join(r.dir, 'src'), '--json').stdout);
  assert.deepEqual([all.kind, all.dir, all.files.length], ['repo', '', 2]);
  assert.equal(JSON.parse(run(r.dir, 'src', '--json').stdout).dir, 'src');
  assert.equal(JSON.parse(run(join(r.dir, 'src'), '.', '--json').stdout).dir, 'src');
  assert.equal(JSON.parse(run('.', '--repo', r.dir, '--json').stdout).files.length, 2);
  for (const args of [['--no-open'], ['--html']]) {
    const out = run(r.dir, ...args);
    assert.equal(out.status, 1, args.join(' '));
    assert.match(out.stderr, /no screen yet.*--json/);
  }
});

test('server: a file film by index only', async (t) => {
  const r = makeRepo(t);
  r.write('a.js', '1\n');
  r.write('b.js', '1\n');
  r.commit('add');
  r.git('mv', 'b.js', 'c.js');
  r.commit('rename');
  rmSync(join(r.dir, 'a.js'));
  r.commit('delete');
  // Anything at the path on disk now must not change which repository is read.
  r.write('a.js/.keep', '');
  const { data, fileFilm } = await buildRepo({ repo: r.dir, redactAuthors: true });
  const { server, url } = await startServer('<p>repo</p>', 0, fileFilm);
  t.after(() => server.close());
  const get = async (path) => {
    const res = await fetch(new URL(path, url));
    return [res.status, await res.text(), res.headers.get('content-security-policy')];
  };
  const [status, body] = await get(`file/${index(data, 'c.js')}`);
  assert.equal(status, 200);
  const film = JSON.parse(body);
  assert.deepEqual([film.file, film.commits.length, film.commits[0].author], ['c.js', 2, 'Author 1']);
  assert.equal(JSON.parse((await get(`file/${index(data, 'a.js')}`))[1]).commits.length, 2);
  assert.match((await get(''))[2], /connect-src 'self'/);
  for (const path of ['file/99', 'file/a.js', 'file/-1', 'file/0/x', 'file/0?x=1', 'file/']) assert.equal((await get(path))[0], 404, path);
  const host = await new Promise((resolve) => request(new URL('file/0', url), { headers: { host: 'evil.example' } }, (res) => resolve(res.statusCode)).end());
  assert.equal(host, 403);
});
