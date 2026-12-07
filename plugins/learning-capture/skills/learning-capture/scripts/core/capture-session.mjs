import { captureEntry } from './append-entry.mjs';
import { progressAfterFailure, takeSpan, uncaptured } from './capture-span.mjs';
import { NoCorpus } from './corpus-decision.mjs';
import { renderProposal, workerInput } from './proposal.mjs';

export function captureIsDue({ corpora, progress, transcript }) {
  return corpora.decision() === 'present' && uncaptured(transcript.size(), progress.read()).due;
}

function captureNext(ports, stillOurs) {
  const { corpora, pending, progress, transcript, worker } = ports;
  if (!captureIsDue(ports)) return false;
  const saved = uncaptured(transcript.size(), progress.read());
  const { text, to } = takeSpan(transcript.records(saved.from), saved.from);
  if (to === saved.from) return false;
  const run = `run ${transcript.path} ${saved.from}`;
  const note = { kind: 'run', transcript: transcript.path, from: saved.from, to };
  pending.keep(run, { ...note, reason: 'the run did not finish', unfinished: true });
  let proposals = [];
  try {
    if (text) proposals = worker.propose(workerInput(text, corpora.inProject().files())).entries;
  } catch (err) {
    if (!stillOurs()) return false;
    pending.keep(run, { ...note, reason: err.message });
    progress.write(progressAfterFailure(saved, to));
    return false;
  }
  if (!stillOurs()) return false;
  for (const proposal of proposals) {
    try {
      captureEntry(renderProposal(proposal), { corpora, pending, keepRefused: true });
    } catch (err) {
      if (!(err instanceof NoCorpus)) continue;
      pending.clear(run);
      return false;
    }
  }
  pending.clear(run);
  progress.write({ offset: to, failures: 0 });
  return true;
}

export function captureSession(ports) {
  let captured = true;
  while (captured && captureIsDue(ports)) captured = ports.progress.exclusively((stillOurs) => captureNext(ports, stillOurs));
}
