import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeRepo } from './helpers.js';
import { renderHtml } from '../src/html.js';

const bin = fileURLToPath(new URL('../bin/linelapse.js', import.meta.url));
const run = (cwd, ...args) => spawnSync(process.execPath, [bin, ...args], { cwd, encoding: 'utf8' });

function fixture(t) {
  const r = makeRepo(t);
  r.write('src/a.js', 'x\n');
  r.write('-dash.txt', 'y\n');
  r.commit('init');
  return r;
}

test('--json, relative paths and dash file names', (t) => {
  const r = fixture(t);
  const out = run(join(r.dir, 'src'), 'a.js', '--json');
  assert.equal(out.status, 0, out.stderr);
  assert.equal(JSON.parse(out.stdout).file, 'src/a.js');
  assert.equal(JSON.parse(run(r.dir, '--json', '--', '-dash.txt').stdout).file, '-dash.txt');
});

test('--help and --version', () => {
  assert.match(run('.', '--help').stdout, /Usage: linelapse/);
  assert.match(run('.', '--version').stdout, /^\d+\.\d+\.\d+\n$/);
});

test('exit codes: 2 for bad arguments, 1 for runtime errors, one line, no stack', (t) => {
  const r = fixture(t);
  for (const args of [['--nope'], ['a', 'b'], ['src/a.js', '--max', '0'], ['src/a.js', '--port', '70000'], ['src/a.js', '--rev=-x'], ['src/a.js', '--rev']]) {
    assert.equal(run(r.dir, ...args).status, 2, args.join(' '));
  }
  for (const args of [['missing.js'], ['src/a.js', '--rev', 'nosuch']]) {
    const out = run(r.dir, ...args, '--json');
    assert.equal(out.status, 1, args.join(' '));
    assert.equal(out.stderr.trim().split('\n').length, 1, out.stderr);
    assert.doesNotMatch(out.stderr, /\n\s+at /);
  }
});

test('--html never overwrites without --force, never the source', { skip: !renderHtml.ready() }, (t) => {
  const r = fixture(t);
  assert.equal(run(r.dir, '--html', 'src/a.js').status, 0);
  const file = join(r.dir, 'a.js.linelapse.html');
  assert.ok(existsSync(file));
  writeFileSync(file, 'mine');
  assert.equal(run(r.dir, 'src/a.js', '--html').status, 1);
  assert.equal(readFileSync(file, 'utf8'), 'mine');
  assert.equal(run(r.dir, 'src/a.js', '--html', '--force').status, 0);
  assert.notEqual(readFileSync(file, 'utf8'), 'mine');
  assert.equal(run(r.dir, 'src/a.js', '--html', 'src/a.js', '--force').status, 1);
  assert.equal(readFileSync(join(r.dir, 'src/a.js'), 'utf8'), 'x\n');
});

/** Start server mode and wait for its address. */
async function start(t, cwd, ...args) {
  const child = spawn(process.execPath, [bin, ...args, '--no-open'], { cwd });
  t.after(() => child.kill());
  let text = '';
  const url = await new Promise((resolve, reject) => {
    child.stdout.on('data', (d) => {
      text += d;
      const m = text.match(/http:\/\/127\.0\.0\.1:\d+\//);
      if (m) resolve(m[0]);
    });
    child.on('exit', () => reject(new Error('exited early')));
  });
  return {
    url,
    async stop() {
      const gone = new Promise((resolve) => child.on('exit', resolve));
      child.kill('SIGINT');
      await gone;
    },
  };
}

test('serves the page until stopped', { skip: !renderHtml.ready(), timeout: 20000 }, async (t) => {
  const r = fixture(t);
  const { url, stop } = await start(t, r.dir, 'src/a.js');
  assert.match(await (await fetch(url)).text(), /__LINELAPSE__/);
  await stop();
});

test('serves the map at / and a line film at /file/0', { skip: !renderHtml.ready(), timeout: 20000 }, async (t) => {
  const r = fixture(t);
  const { url, stop } = await start(t, r.dir);
  const map = await (await fetch(url)).text();
  assert.match(map, /aria-label="Map of the files/);
  assert.match(map, /"live":true/);
  const res = await fetch(new URL('file/0', url));
  assert.equal(res.status, 200);
  const film = await res.text();
  assert.match(film, /aria-label="Line history"/);
  assert.match(film, /"map":true/);
  await stop();
});

test('a folder with --html writes the map page without any source text', { skip: !renderHtml.ready() }, (t) => {
  const r = makeRepo(t);
  const line = 'const onlyInSource_9f3 = 1;';
  r.write('src/a.js', `${line}\n`);
  r.commit('init');
  const written = () => readFileSync(join(r.dir, 'out.html'), 'utf8');
  const out = run(r.dir, 'src', '--html', 'out.html');
  assert.equal(out.status, 0, out.stderr);
  assert.match(written(), /aria-label="Map of the files/);
  assert.match(written(), /src\/a\.js/);
  assert.ok(!written().includes(line));
  writeFileSync(join(r.dir, 'out.html'), 'mine');
  assert.equal(run(r.dir, 'src', '--html', 'out.html').status, 1);
  assert.equal(written(), 'mine');
  // Control: the line film of the same file does hold the line, so the check above can fail.
  assert.equal(run(r.dir, 'src/a.js', '--html', 'out.html', '--force').status, 0);
  assert.ok(written().includes(line));
});

test('--until pins one UTC snapshot before classifying files, folders and repository maps', (t) => {
  const r = makeRepo(t);
  const commit = (subject, date) => {
    const original = process.env.GIT_COMMITTER_DATE;
    try {
      process.env.GIT_COMMITTER_DATE = date;
      r.commit(subject, '--date', subject === 'boundary' ? '2024-03-02T10:00:00Z' : date);
    } finally {
      if (original === undefined) delete process.env.GIT_COMMITTER_DATE;
      else process.env.GIT_COMMITTER_DATE = original;
    }
  };
  r.write('src/x', 'one\n');
  commit('start', '2024-02-28T00:00:00Z');
  r.write('src/x', 'two\n');
  commit('boundary', '2024-02-29T23:59:59Z');
  const expected = r.git('rev-parse', 'HEAD').trim();
  r.git('rm', 'src/x');
  r.write('src/x/child', 'later\n');
  commit('next day', '2024-03-01T00:00:00Z');
  for (const paths of [[], ['src'], ['src/x']]) {
    const out = run(r.dir, ...paths, '--json', '--until', '2024-02-29', '--since', '2024-02-29T00:00:00Z');
    assert.equal(out.status, 0, out.stderr);
    const data = JSON.parse(out.stdout);
    assert.deepEqual(data.commits.map((c) => c.subject), ['boundary']);
    if (paths[0] === 'src/x') assert.equal(data.file, 'src/x');
    else assert.equal(data.rev, expected);
    assert.doesNotMatch(out.stdout, /next day|src\/x\/child/);
  }
  const prev = run(r.dir, '--json', '--until', '2024-03-01', '--rev', 'HEAD~2');
  assert.equal(JSON.parse(prev.stdout).commits.at(-1).subject, 'start');
  assert.equal(run(r.dir, '--json', '--until', '2024-02-27').status, 1);
  for (const date of ['2024-02-30', '2023-02-29', 'today', '', '-1']) {
    assert.equal(run(r.dir, '--json', '--until=' + date).status, 2, date);
  }
});

test('redact messages omits subjects, bodies and PR numbers from both exports', (t) => {
  const r = fixture(t);
  r.write('src/a.js', 'updated\n');
  r.commit('UnpublishedName (#702)\n\nInternalNotes');
  for (const scope of [[], ['src/a.js']]) {
    const before = run(r.dir, ...scope, '--json');
    assert.match(before.stdout, /UnpublishedName/);
    const after = run(r.dir, ...scope, '--redact-messages', '--redact-authors', '--json');
    assert.equal(after.status, 0, after.stderr);
    assert.doesNotMatch(after.stdout, /UnpublishedName|InternalNotes/);
    const original = JSON.parse(before.stdout).commits;
    const commits = JSON.parse(after.stdout).commits;
    assert.deepEqual(commits.map(c => c.hash), original.map(c => c.hash));
    assert.ok(original.some(c => c.pr === 702));
    for (const c of commits) {
      assert.equal(c.subject, 'Commit ' + c.short);
      assert.equal(c.body, '');
      assert.equal(c.pr, null);
      assert.match(c.author, /^Author \d+$/);
    }
    const path = scope.length ? 'file.html' : 'repo.html';
    const html = run(r.dir, ...scope, '--redact-messages', '--html', path);
    assert.equal(html.status, 0, html.stderr);
    assert.doesNotMatch(readFileSync(join(r.dir, path), 'utf8'), /UnpublishedName|InternalNotes/);
  }
});
