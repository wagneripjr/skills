import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { corpusDecision } from '../core/corpus-decision.mjs';
import { CORPUS_DIR, CORPUS_FILES } from '../core/entry-format.mjs';
import { corpora } from '../ports/corpora.mjs';
import { corpusOnDisk, startFromTemplate } from './corpus-on-disk.mjs';
import { isDirectory, isFile } from './paths.mjs';

export function projectCorpora(root, machineLocal) {
  const dir = join(root, CORPUS_DIR);
  const gitignore = join(root, '.gitignore');
  return corpora({
    root,
    machineLocal,
    decision: () => corpusDecision({ hasCorpus: isDirectory(dir), gitignore: () => (isFile(gitignore) ? readFileSync(gitignore, 'utf8') : '') }),
    create() {
      mkdirSync(dir, { recursive: true });
      return Object.values(CORPUS_FILES).map((name) => ({ name, created: startFromTemplate(dir, name) }));
    },
    inProject: () => corpusOnDisk(dir),
    onThisMachine() {
      mkdirSync(machineLocal, { recursive: true });
      return corpusOnDisk(machineLocal);
    },
  });
}
