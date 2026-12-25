import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeRepo, assertFramesMatchGit } from './helpers.js';
import { buildHistory } from '../src/history.js';

const load = (repo, file, opts) => buildHistory({ file, repo: repo.dir, ...opts });
const text = (lines) => `${lines.join('\n')}\n`;
const writer = (d, word) => {
  const line = d.lines.find((l) => l.text === word);
  return (line.src === null ? d.commits[line.born] : d.sources[line.src]).subject;
};
const BASE = ['a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i'];
const edit = (at, word) => BASE.map((l, i) => (i === at ? word : l));

function start(t) {
  const r = makeRepo(t);
  r.write('f', text(BASE));
  r.commit('base');
  return r;
}
function branch(r, name, commits) {
  r.git('checkout', '-q', '-b', name, 'main');
  for (const [subject, lines, ...extra] of commits) {
    r.write('f', text(lines));
    r.commit(subject, ...extra);
  }
  r.git('checkout', '-q', 'main');
}
const onMain = (r, subject = 'main') => {
  r.write('other', `${subject}\n`);
  r.commit(subject);
};

test('the film follows the main line and credits merged lines to their writers', async (t) => {
  const r = start(t);
  r.git('config', 'user.name', 'Grace');
  branch(r, 'side', [['side one', edit(0, 'A')], ['side two mail x@corp.com', [...edit(0, 'A'), 'z'], '-m', 'Co-authored-by: Claude <noreply@anthropic.com>']]);
  r.git('config', 'user.name', 'Ada');
  r.write('f', text(edit(4, 'E')));
  r.commit('on main');
  r.git('merge', '-q', '--no-ff', '-m', 'merge side', 'side');
  const d = await load(r, 'f');
  assert.deepEqual(d.commits.map((c) => c.subject), ['base', 'on main', 'merge side']);
  assertFramesMatchGit(assert, r, d);
  assert.equal(writer(d, 'A'), 'side one');
  assert.equal(writer(d, 'z'), 'side two mail [email]');
  assert.equal(writer(d, 'E'), 'on main');
  const two = d.sources.find((s) => s.subject.startsWith('side two'));
  assert.equal(two.origin.name, 'Claude');
  assert.equal(two.path, 'f');
  assert.equal(two.short, two.hash.slice(0, 7));
  assert.equal(d.sources.length, 2);
  assert.ok(d.lines.every((l) => l.src === null || d.sources[l.src]));
  assert.doesNotMatch(JSON.stringify(d), /@corp\.com|noreply@/);

  const hidden = await load(r, 'f', { redactAuthors: true });
  assert.deepEqual(hidden.commits.map((c) => c.author), ['Author 1', 'Author 1', 'Author 1']);
  assert.deepEqual(hidden.sources.map((c) => c.author), ['Author 2', 'Author 2']);
});

test('a -s ours merge brings nothing: the last frame is still the file at HEAD', async (t) => {
  const r = start(t);
  branch(r, 'side', [['side', edit(0, 'DROPPED')]]);
  onMain(r);
  r.git('merge', '-q', '-s', 'ours', '-m', 'ours', 'side');
  const d = await load(r, 'f');
  assert.deepEqual(d.commits.map((c) => c.subject), ['base']);
  assert.deepEqual(d.sources, []);
  assertFramesMatchGit(assert, r, d);
});

test('lines written by the merge itself have no source', async (t) => {
  const r = start(t);
  branch(r, 'side', [['side', edit(0, 'S')]]);
  r.write('f', text(edit(0, 'M')));
  r.commit('main');
  assert.throws(() => r.git('merge', 'side'));
  r.write('f', text(edit(0, 'RESOLVED')));
  r.commit('resolve');
  const d = await load(r, 'f');
  assert.equal(d.lines.find((l) => l.text === 'RESOLVED').src, null);
  assert.equal(writer(d, 'RESOLVED'), 'resolve');
  assertFramesMatchGit(assert, r, d);
});

test('octopus merge', async (t) => {
  const r = start(t);
  branch(r, 'one', [['one', edit(0, 'ONE')]]);
  branch(r, 'two', [['two', edit(8, 'TWO')]]);
  onMain(r);
  r.git('merge', '-q', '-m', 'octopus', 'one', 'two');
  const d = await load(r, 'f');
  assert.deepEqual([writer(d, 'ONE'), writer(d, 'TWO')], ['one', 'two']);
  assertFramesMatchGit(assert, r, d);
});

test('a file born on a side branch arrives with the merge', async (t) => {
  const r = makeRepo(t);
  onMain(r, 'start');
  branch(r, 'side', [['born', ['one', 'two']], ['grown', ['one', 'two', 'three']]]);
  onMain(r);
  r.git('merge', '-q', '--no-ff', '-m', 'merge', 'side');
  const d = await load(r, 'f');
  assert.deepEqual(d.commits.map((c) => c.subject), ['merge']);
  assert.deepEqual([writer(d, 'one'), writer(d, 'three')], ['born', 'grown']);
  assertFramesMatchGit(assert, r, d);
});

test('a rename made on a side branch is followed through the merge', async (t) => {
  const r = start(t);
  r.git('checkout', '-q', '-b', 'side');
  r.git('mv', 'f', 'g');
  r.write('g', text(edit(0, 'A')));
  r.commit('renamed');
  r.git('checkout', '-q', 'main');
  onMain(r);
  r.git('merge', '-q', '--no-ff', '-m', 'merge', 'side');
  const d = await load(r, 'g');
  assert.deepEqual(d.commits.map((c) => c.path), ['f', 'g']);
  assert.equal(writer(d, 'A'), 'renamed');
  assertFramesMatchGit(assert, r, d);
});
