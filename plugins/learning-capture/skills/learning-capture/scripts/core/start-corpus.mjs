import { CORPUS_DIR } from './entry-format.mjs';

const ABSENT_BY_DECISION_EXIT = 3;

export function startCorpus(corpora) {
  const decision = corpora.decision();
  const told = (lines, exit) => ({ outcomes: [`decision: ${decision}`, ...lines].map((text) => ({ ok: true, text })), exit });
  if (decision === 'absent-by-decision') {
    return told([
      `${CORPUS_DIR}/ is gitignored and absent in ${corpora.root}: the corpus was removed on purpose.`,
      'Nothing was written. Capture to machine-local memory instead: append.mjs writes there for this project.',
      'Tell the user that path and why.',
      `machine-local: ${corpora.machineLocal}`,
    ], ABSENT_BY_DECISION_EXIT);
  }
  const files = corpora.create();
  return told([`corpus: ${corpora.inProject().path}`, ...files.map(({ name, created }) => `${created ? 'created' : 'kept'}: ${CORPUS_DIR}/${name}`)], 0);
}
