import { existsSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { pending } from '../ports/pending.mjs';

export function pendingOnDisk(state, root) {
  const dir = state.pendingOf(root);
  const read = (path) => {
    try {
      return { ...state.readJson(path), path };
    } catch (err) {
      return { path, kind: 'unreadable', reason: err.message };
    }
  };
  return pending({
    keep(key, item) {
      const path = state.fileFor(dir, key);
      state.writeJson(path, { key, at: new Date().toISOString(), ...item });
      return path;
    },
    has: (key) => existsSync(state.fileFor(dir, key)),
    clear: (key) => rmSync(state.fileFor(dir, key), { force: true }),
    list: () => (existsSync(dir) ? readdirSync(dir) : []).filter((name) => name.endsWith('.json')).sort().map((name) => read(join(dir, name))),
  });
}
