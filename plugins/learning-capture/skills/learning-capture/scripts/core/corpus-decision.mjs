import { CORPUS_DIR } from './entry-format.mjs';

const IGNORES_CORPUS = [CORPUS_DIR, `/${CORPUS_DIR}`].flatMap((line) => [line, `${line}/`]);

export class NoCorpus extends Error {}

export function corpusDecision({ hasCorpus, gitignore }) {
  if (hasCorpus) return 'present';
  return gitignore().split(/\r?\n/).some((line) => IGNORES_CORPUS.includes(line.trim())) ? 'absent-by-decision' : 'may-create';
}

export function destination(corpora) {
  const decision = corpora.decision();
  if (decision === 'may-create') throw new NoCorpus(`${corpora.root} has no ${CORPUS_DIR}/: run bootstrap.mjs first`);
  return decision === 'present' ? corpora.inProject() : corpora.onThisMachine();
}
