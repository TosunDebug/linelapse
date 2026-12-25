import { test } from 'node:test';
import assert from 'node:assert/strict';
import { makeRepo, assertFramesMatchGit } from './helpers.js';
import { buildHistory } from '../src/history.js';

const load = (repo, file) => buildHistory({ file, repo: repo.dir });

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
