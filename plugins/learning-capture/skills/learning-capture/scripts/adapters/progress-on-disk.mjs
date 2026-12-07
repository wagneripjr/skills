import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { progress } from '../ports/progress.mjs';
import { RUN_LIMIT_MS } from '../ports/worker.mjs';

const UNREAD = { offset: 0, failures: 0 };

function abandoned(lock) {
  try {
    if (Date.now() - statSync(lock).mtimeMs > RUN_LIMIT_MS) return true;
    const pid = Number(readFileSync(lock, 'utf8'));
    if (!Number.isSafeInteger(pid) || pid <= 0) return false;
    process.kill(pid, 0);
    return false;
  } catch (err) {
    return err.code === 'ESRCH';
  }
}

function acquire(lock) {
  mkdirSync(dirname(lock), { recursive: true });
  if (abandoned(lock)) rmSync(lock, { force: true });
  try {
    writeFileSync(lock, String(process.pid), { flag: 'wx' });
    return true;
  } catch (err) {
    if (err.code !== 'EEXIST') throw err;
    return false;
  }
}

export function progressOnDisk(state, sessionId) {
  const file = `${state.ofSession(sessionId)}.json`;
  const lock = `${state.ofSession(sessionId)}.lock`;
  return progress({
    read() {
      try {
        const { offset, failures } = state.readJson(file);
        return [offset, failures].every((value) => Number.isSafeInteger(value) && value >= 0) ? { offset, failures } : UNREAD;
      } catch {
        return UNREAD;
      }
    },
    write: (value) => state.writeJson(file, value),
    exclusively(work) {
      if (!acquire(lock)) return false;
      const stillOurs = () => existsSync(lock) && readFileSync(lock, 'utf8') === String(process.pid);
      try {
        return work(stillOurs);
      } finally {
        if (stillOurs()) rmSync(lock, { force: true });
      }
    },
  });
}
