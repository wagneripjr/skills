import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export function startDetached(scriptUrl, args, cwd) {
  const child = spawn(process.execPath, [fileURLToPath(scriptUrl), ...args], { cwd, detached: true, stdio: 'ignore', windowsHide: true });
  child.on('error', () => {});
  child.unref();
}
