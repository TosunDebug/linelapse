import { test } from 'node:test';
import assert from 'node:assert/strict';
import { matchLines, pairSimilar } from '../src/diff.js';

test('matchLines finds a longest common subsequence', () => {
  assert.deepEqual(matchLines([...'abcabba'], [...'cbabac']).length, 4);
  assert.deepEqual(matchLines(['a', 'b'], ['a', 'x', 'b']), [[0, 0], [1, 2]]);
});

test('pairSimilar keeps order and needs Dice >= 0.5', () => {
  assert.deepEqual(pairSimilar(['foo(a, b)', 'zzz'], ['qqq', 'foo(a, c)']), [[0, 1]]);
});

test('a total rewrite of a huge file stays bounded', () => {
  const a = Array.from({ length: 50000 }, (_, i) => `a${i}`);
  const b = Array.from({ length: 50000 }, (_, i) => `b${i}`);
  assert.deepEqual(matchLines(a, b), []);
  assert.deepEqual(matchLines(a, [...a].reverse()), []);
});
