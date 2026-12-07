import { createHash } from 'node:crypto';
import { realpathSync, statSync } from 'node:fs';
import { resolve } from 'node:path';

function is(path, kind) {
  try {
    return statSync(path)[kind]();
  } catch {
    return false;
  }
}

export const isDirectory = (path) => is(path, 'isDirectory');
export const isFile = (path) => is(path, 'isFile');
export const digest = (text) => createHash('sha256').update(text).digest('hex');

export function real(path) {
  try {
    return realpathSync.native(path);
  } catch {
    return resolve(path);
  }
}
