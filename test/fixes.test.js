import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeRepo } from './helpers.js';
import { buildRepo } from '../src/repo.js';

const bin = fileURLToPath(new URL('../bin/linelapse.js', import.meta.url));
const run = (cwd, ...args) => spawnSync(process.execPath, [bin, ...args], { cwd, encoding: 'utf8' });
const json = (cwd, ...args) => {
  const out = run(cwd, ...args, '--json');
  assert.equal(out.status, 0, out.stderr);
  return JSON.parse(out.stdout);
};

test('--html with an .html name and no input writes the repository film to it', (t) => {
  const r = makeRepo(t);
  r.write('src/a.js', 'x\n');
  r.write('index.html', '<p>\n');
  r.commit('init');
  for (const name of ['film.html', 'film.HTM']) {
    const out = run(r.dir, '--html', name);
    assert.equal(out.status, 0, out.stderr);
    assert.match(readFileSync(join(r.dir, name), 'utf8'), /"kind":"repo"/);
  }
  // Ambiguous: never write over an existing file without --force, and say how to film it instead.
  const refused = run(r.dir, '--html', 'index.html');
  assert.equal(refused.status, 1);
  assert.match(refused.stderr, /already exists.*linelapse index\.html --html/);
  assert.equal(readFileSync(join(r.dir, 'index.html'), 'utf8'), '<p>\n');
  assert.equal(run(r.dir, 'index.html', '--html').status, 0);
  assert.match(readFileSync(join(r.dir, 'index.html.linelapse.html'), 'utf8'), /"file":"index\.html"/);
  assert.equal(run(r.dir, '--html', 'src/a.js').status, 0);
  assert.ok(existsSync(join(r.dir, 'a.js.linelapse.html')));
});

test('a folder that is gone from disk is still filmed as a folder', (t) => {
  const r = makeRepo(t);
  r.write('old/deep/a.js', 'x\n');
  r.write('old/b.js', 'y\n');
  r.write('keep.js', 'k\n');
  r.write('was-file', 'f\n');
  r.commit('init');
  r.git('tag', 'v1');
  rmSync(join(r.dir, 'old'), { recursive: true });
  rmSync(join(r.dir, 'was-file'));
  r.write('was-file/now.js', 'n\n');
  r.commit('remove old, was-file becomes a folder');

  for (const args of [['old'], ['old/'], ['old', '--rev', 'v1'], ['old/deep']]) {
    assert.equal(json(r.dir, ...args).kind, 'repo', args.join(' '));
  }
  assert.equal(json(r.dir, 'old/b.js').file, 'old/b.js');
  assert.equal(json(r.dir, 'was-file', '--rev', 'v1').file, 'was-file');
  assert.equal(json(r.dir, 'was-file').kind, 'repo');
  writeFileSync(join(r.dir, 'old'), 'now a file\n');
  assert.equal(json(r.dir, 'old', '--rev', 'v1').kind, 'repo');
  rmSync(join(r.dir, 'old'));
  writeFileSync(join(r.dir, 'untracked.js'), 'u\n');
  assert.match(run(r.dir, 'untracked.js', '--json').stderr, /No git history for untracked\.js/);
});

test('a file the map shows but --since left unchanged still has its line film', async (t) => {
  const r = makeRepo(t);
  const at = (date) => ['--date', date];
  process.env.GIT_COMMITTER_DATE = '2020-01-01T00:00:00Z';
  r.write('quiet.js', 'q\n');
  r.commit('old', ...at('2020-01-01T00:00:00Z'));
  process.env.GIT_COMMITTER_DATE = '2024-01-01T00:00:00Z';
  r.write('busy.js', 'b\n');
  r.commit('new', ...at('2024-01-01T00:00:00Z'));
  delete process.env.GIT_COMMITTER_DATE;

  const { data, fileFilm } = await buildRepo({ repo: r.dir, since: '2023-01-01' });
  const film = await fileFilm(data.files.findIndex((f) => f.path === 'quiet.js'));
  assert.equal(film.file, 'quiet.js');
  assert.equal(film.commits.length, 1);
});

test('two files that ended on the same path each open their own film', async (t) => {
  const r = makeRepo(t);
  r.write('x.js', 'first one\nfirst two\nfirst three\n');
  r.write('y.js', 'second a\nsecond b\nsecond c\n');
  // Same again with the renamed file listed before the deleted one.
  r.write('a.js', 'third a\nthird b\nthird c\n');
  r.write('b.js', 'fourth a\nfourth b\nfourth c\n');
  r.commit('init');
  r.git('rm', '-q', 'x.js', 'b.js');
  r.commit('delete x and b');
  r.git('mv', 'y.js', 'x.js');
  r.git('mv', 'a.js', 'b.js');
  r.commit('rename');

  const { data, fileFilm } = await buildRepo({ repo: r.dir });
  const seen = [];
  for (let i = 0; i < data.files.length; i++) {
    const words = new Set((await fileFilm(i)).lines.map((l) => l.text.split(' ')[0]));
    assert.equal(words.size, 1, `${data.files[i].path}: ${[...words]}`);
    seen.push(`${data.files[i].path} ${[...words]}`);
  }
  assert.deepEqual(seen.sort(), ['b.js fourth', 'b.js third', 'x.js first', 'x.js second']);
});

test('deleted file film excludes later files inside a directory at the same path', async (t) => {
  const r = makeRepo(t);
  r.write('x', 'original file\n');
  r.write('control', 'kept file\n');
  r.commit('add files');
  r.git('rm', '-q', 'x');
  r.commit('delete x');
  r.write('x/child', 'new child\n');
  r.commit('add child');

  const { data, fileFilm } = await buildRepo({ repo: r.dir });
  const film = await fileFilm(data.files.findIndex((f) => f.path === 'x'));
  assert.deepEqual(film.commits.map((c) => c.subject), ['add files', 'delete x']);
  assert.deepEqual(film.lines.map((l) => l.text), ['original file']);
  const control = await fileFilm(data.files.findIndex((f) => f.path === 'control'));
  assert.deepEqual(control.lines.map((l) => l.text), ['kept file']);
  const child = await fileFilm(data.files.findIndex((f) => f.path === 'x/child'));
  assert.deepEqual(child.lines.map((l) => l.text), ['new child']);
});