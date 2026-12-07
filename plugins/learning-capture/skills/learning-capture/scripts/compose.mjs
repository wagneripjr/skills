import { claudeClient } from './adapters/claude-client.mjs';
import { claudeTranscript } from './adapters/claude-transcript.mjs';
import { pendingOnDisk } from './adapters/pending-on-disk.mjs';
import { progressOnDisk } from './adapters/progress-on-disk.mjs';
import { projectCorpora } from './adapters/project-corpora.mjs';
import { projectRoot } from './adapters/project-on-disk.mjs';
import { stateFolder } from './adapters/state-folder.mjs';
import { INSTRUCTIONS, SCHEMA } from './core/proposal.mjs';

export function projectPorts([start, sessionDir]) {
  const root = projectRoot(start, sessionDir);
  const state = stateFolder();
  return { corpora: projectCorpora(root, state.machineLocalCorpus(root)), pending: pendingOnDisk(state, root) };
}

export function workerPort(model) {
  return claudeClient({ cwd: stateFolder().path, instructions: INSTRUCTIONS, schema: SCHEMA, model });
}

export function sessionPorts(place, sessionId, transcriptPath) {
  return {
    ...projectPorts(place),
    progress: progressOnDisk(stateFolder(), sessionId),
    transcript: claudeTranscript(transcriptPath),
    worker: workerPort(),
  };
}
