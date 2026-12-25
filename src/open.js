import { spawn } from 'node:child_process';
import { release } from 'node:os';
import { dirname, isAbsolute, join } from 'node:path';
import { childEnv, findExecutable } from './which.js';

export function candidates(url) {
  if (process.platform === 'win32') {
    const root = process.env.SystemRoot;
    const system = join(root && isAbsolute(root) ? root : 'C:\\Windows', 'System32');
    return [[join(system, 'rundll32.exe'), ['url.dll,FileProtocolHandler', url]]];
  }
  if (process.platform === 'darwin') return [['/usr/bin/open', [url]]];
  const names = /microsoft/i.test(release()) ? ['wslview', 'explorer.exe', 'xdg-open'] : ['xdg-open'];
  return names.map((name) => [findExecutable(name), [url]]).filter(([command]) => command);
}

/** Best effort, no shell. The URL is always printed by the caller, so failure is silent. */
export function openBrowser(url, [first, ...rest] = candidates(url)) {
  if (!first) return;
  const child = spawn(first[0], first[1], { cwd: dirname(first[0]), env: childEnv(), detached: true, stdio: 'ignore' });
  child.on('error', () => openBrowser(url, rest));
  child.unref();
}
