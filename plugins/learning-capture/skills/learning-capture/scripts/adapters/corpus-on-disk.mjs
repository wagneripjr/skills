import { appendFileSync, closeSync, constants, copyFileSync, existsSync, fstatSync, openSync, readdirSync, readFileSync, readSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { isCorpusFile } from '../core/entry-format.mjs';
import { corpus } from '../ports/corpora.mjs';
import { isDirectory, isFile } from './paths.mjs';

const TEMPLATES = fileURLToPath(new URL('../../assets/', import.meta.url));
const LOCK = '.append.lock';
const LOCK_WAIT_MS = 10_000;
const LOCK_POLL_MS = 20;
const APPEND_ONLY = constants.O_RDWR | constants.O_APPEND | constants.O_CREAT | (constants.O_NOFOLLOW ?? 0);

let lockWait = LOCK_WAIT_MS;

export function startFromTemplate(dir, name) {
  if (existsSync(join(dir, name))) return false;
  try {
    copyFileSync(join(TEMPLATES, name), join(dir, name), constants.COPYFILE_EXCL);
    return true;
  } catch (err) {
    if (err.code !== 'EEXIST') throw err;
    return false;
  }
}

function holdingLock(dir, work) {
  const lock = join(dir, LOCK);
  const deadline = Date.now() + lockWait;
  for (;;) {
    try {
      closeSync(openSync(lock, 'wx'));
      break;
    } catch (err) {
      if (err.code !== 'EEXIST') throw err;
      if (Date.now() >= deadline) {
        lockWait = 0;
        throw new Error(`${lock} is held. If no append is running, a crashed one left it: delete it and retry`);
      }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, LOCK_POLL_MS);
    }
  }
  try {
    return work();
  } finally {
    rmSync(lock, { force: true });
  }
}

function appendText(path, text) {
  const fd = openSync(path, APPEND_ONLY);
  try {
    const { size } = fstatSync(fd);
    const last = Buffer.alloc(1);
    if (size > 0) readSync(fd, last, 0, 1, size - 1);
    const gap = last[0] === 0x0a ? '\n' : '\n\n';
    appendFileSync(fd, `${size === 0 ? '' : gap}${text}\n`);
  } finally {
    closeSync(fd);
  }
}

export function corpusOnDisk(dir) {
  return corpus({
    path: dir,
    files: () => (isDirectory(dir) ? readdirSync(dir) : [])
      .filter((name) => isCorpusFile(name) && isFile(join(dir, name))).sort()
      .map((name) => ({ path: join(dir, name), text: readFileSync(join(dir, name), 'utf8') })),
    exclusively: (work) => holdingLock(dir, work),
    add(name, text) {
      startFromTemplate(dir, name);
      appendText(join(dir, name), text);
      return join(dir, name);
    },
  });
}
