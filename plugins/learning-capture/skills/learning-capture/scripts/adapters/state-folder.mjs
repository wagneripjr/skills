import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join } from 'node:path';
import { digest } from './paths.mjs';

export function stateFolder() {
  const configured = process.env.XDG_STATE_HOME ?? '';
  const path = join(isAbsolute(configured) ? configured : join(homedir(), '.local', 'state'), 'learning-capture');
  const ofProject = (root) => join(path, 'projects', `${basename(root)}-${digest(root).slice(0, 12)}`);
  return {
    path,
    pendingOf: (root) => join(ofProject(root), 'pending'),
    machineLocalCorpus: (root) => join(ofProject(root), 'learnings'),
    ofSession: (sessionId) => join(path, 'sessions', digest(sessionId)),
    fileFor: (dir, key) => join(dir, `${digest(key).slice(0, 24)}.json`),
    readJson: (file) => JSON.parse(readFileSync(file, 'utf8')),
    writeJson(file, value) {
      mkdirSync(dirname(file), { recursive: true });
      const staging = `${file}.${process.pid}.tmp`;
      writeFileSync(staging, `${JSON.stringify(value, null, 2)}\n`);
      renameSync(staging, file);
    },
  };
}
