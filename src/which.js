import { accessSync, constants, statSync } from 'node:fs';
import { delimiter, join } from 'node:path';

// Windows searches the current folder first, and a "." or empty PATH entry does so everywhere:
// running a bare "git" inside an untrusted repository would start its git.exe. So only absolute entries count.
const windows = process.platform === 'win32';
const absolute = (dir) => (windows ? /^([a-z]:[\\/]|\\\\)/i.test(dir) : dir.startsWith('/'));

const directories = () => (process.env.PATH ?? '').split(delimiter)
  .map((dir) => (windows ? dir.replace(/"/g, '') : dir))
  // npx puts the current project's node_modules/.bin on PATH; that folder belongs to the repository too.
  .filter((dir) => absolute(dir) && !/[\\/]node_modules[\\/]\.bin[\\/]*$/i.test(dir));

/** Full path of a program found in an absolute PATH entry, or null. */
export function findExecutable(name) {
  for (const dir of directories()) {
    for (const extension of windows ? ['.exe', '.com'] : ['']) {
      const file = join(dir, name + extension);
      try {
        if (!statSync(file).isFile()) continue;
        if (!windows) accessSync(file, constants.X_OK);
        return file;
      } catch { /* not here */ }
    }
  }
  return null;
}

/** Environment for child processes, so that whatever they start cannot come from the current folder either. */
export function childEnv(extra) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !(windows ? /^path$/i.test(key) : key === 'PATH')));
  return { ...env, PATH: directories().join(delimiter), NoDefaultCurrentDirectoryInExePath: '1', ...extra };
}
