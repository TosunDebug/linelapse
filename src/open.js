import { spawn } from 'node:child_process';
import { release } from 'node:os';

function candidates(url) {
  if (process.platform === 'win32') return [['rundll32', ['url.dll,FileProtocolHandler', url]]];
  if (process.platform === 'darwin') return [['open', [url]]];
  const linux = [['xdg-open', [url]]];
  return /microsoft/i.test(release()) ? [['wslview', [url]], ['explorer.exe', [url]], ...linux] : linux;
}

/** Best effort, no shell. The URL is always printed by the caller, so failure is silent. */
export function openBrowser(url, [first, ...rest] = candidates(url)) {
  if (!first) return;
  const child = spawn(first[0], first[1], { detached: true, stdio: 'ignore' });
  child.on('error', () => openBrowser(url, rest));
  child.unref();
}
