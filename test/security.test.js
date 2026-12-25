import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, copyFileSync, mkdirSync, writeFileSync } from 'node:fs';
import { delimiter, isAbsolute, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { makeRepo } from './helpers.js';
import { candidates } from '../src/open.js';

const bin = fileURLToPath(new URL('../bin/linelapse.js', import.meta.url));
const windows = process.platform === 'win32';

/** A harmless stand-in for a planted git: it only fails. */
function plant(dir) {
  mkdirSync(dir, { recursive: true });
  if (windows) return copyFileSync(join(process.env.SystemRoot, 'System32', 'whoami.exe'), join(dir, 'git.exe'));
  writeFileSync(join(dir, 'git'), '#!/bin/sh\nexit 97\n');
  chmodSync(join(dir, 'git'), 0o755);
}

for (const [label, where, prefix] of [
  ['the repository folder itself (no PATH entry)', '.', null],
  ['a "." PATH entry', '.', '.'],
  ['an empty PATH entry', '.', ''],
  ['a relative PATH entry', 'tools', 'tools'],
  ['node_modules/.bin, which npx puts on PATH', 'node_modules/.bin', (dir) => join(dir, 'node_modules', '.bin')],
]) {
  test(`a git planted in ${label} is never run`, (t) => {
    const r = makeRepo(t);
    r.write('a', '1\n');
    r.commit('add');
    plant(join(r.dir, where));
    // Shells may set this variable and so hide the hole: remove it.
    const env = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(path|NoDefaultCurrentDirectoryInExePath)$/i.test(k)));
    env.PATH = prefix === null ? process.env.PATH : `${typeof prefix === 'function' ? prefix(r.dir) : prefix}${delimiter}${process.env.PATH}`;
    const out = spawnSync(process.execPath, [bin, 'a', '--json'], { cwd: r.dir, env, encoding: 'utf8' });
    assert.equal(out.status, 0, out.stderr);
    assert.equal(JSON.parse(out.stdout).commits.length, 1);
  });
}

test('browser openers are started by absolute path only', () => {
  for (const [command] of candidates('http://127.0.0.1:1/')) assert.ok(isAbsolute(command), command);
  if (windows) assert.match(candidates('x')[0][0], /System32[\\/]rundll32\.exe$/i);
});
