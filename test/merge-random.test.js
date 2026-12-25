import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import { makeRepo, assertFramesMatchGit } from './helpers.js';
import { buildHistory } from '../src/history.js';

/** Random branched history. Every line ever written is unique, so there is only one right diff. */
function grow(r, seed) {
  const rnd = (n) => (seed = (seed * 48271) % 2147483647) % n;
  let serial = 0;
  const fresh = () => `line ${serial++}`;
  const read = () => r.git('show', 'HEAD:f').split('\n').filter(Boolean);
  const save = (lines, subject) => {
    r.write('f', lines.map((l) => `${l}\n`).join(''));
    r.commit(subject);
  };
  const change = (subject) => {
    const lines = read();
    for (let k = rnd(4) + 1; k > 0; k--) {
      const at = rnd(lines.length + 1);
      const op = rnd(3);
      if (op === 0 || at === lines.length) lines.splice(at, 0, fresh());
      else if (op === 1 && lines.length > 4) lines.splice(at, 1);
      else lines[at] = fresh();
    }
    save(lines, subject);
  };
  const merge = (name) => {
    try {
      r.git('merge', '--no-ff', '-m', `merge ${name}`, name);
    } catch {
      const stage = (n) => r.git('show', `:${n}:f`).split('\n').filter(Boolean);
      const [base, ours, theirs] = [stage(1), stage(2), stage(3)];
      save([...ours, ...theirs.filter((l) => !base.includes(l)), fresh()], `resolve ${name}`);
    }
  };

  r.write('f', Array.from({ length: 30 }, fresh).join('\n') + '\n');
  r.commit('base');
  for (let round = 0; round < 4; round++) {
    const name = `side${round}`;
    r.git('checkout', '-q', '-b', name);
    for (let i = rnd(3); i >= 0; i--) change(`${name} work ${i}`);
    r.git('checkout', '-q', 'main');
    if (rnd(2)) change(`main ${round}`);
    if (rnd(3) === 0) { // back-merge main into the side branch, then keep working there
      r.git('checkout', '-q', name);
      merge('main');
      change(`${name} after back-merge`);
      r.git('checkout', '-q', 'main');
    }
    merge(name);
  }
}

describe('random branched histories agree with git', { concurrency: true }, () => {
  for (const seed of [11, 2024, 90001]) {
    test(`seed ${seed}: every frame equals git show, every line equals git blame`, async (t) => {
      const r = makeRepo(t);
      grow(r, seed);
      const d = await buildHistory({ file: 'f', repo: r.dir });
      assertFramesMatchGit(assert, r, d);
      const blame = r.git('blame', '--root', '-s', '-l', 'HEAD', '--', 'f').trim().split('\n').map((l) => l.split(' ')[0]);
      const ours = d.frames.at(-1).map((id) => {
        const line = d.lines[id];
        return (line.src === null ? d.commits[line.born] : d.sources[line.src]).hash;
      });
      assert.deepEqual(ours, blame);
      assert.ok(d.sources.length > 0);
      assert.equal(new Set(d.sources.map((s) => s.hash)).size, d.sources.length);
    });
  }
});
