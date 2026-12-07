#!/usr/bin/env node
import { answerHook, sessionPlace } from '../skills/learning-capture/scripts/adapters/hook-payload.mjs';
import { APPEND_SCRIPT } from '../skills/learning-capture/scripts/adapters/plugin-files.mjs';
import { projectPorts } from '../skills/learning-capture/scripts/compose.mjs';
import { failureNotice } from '../skills/learning-capture/scripts/core/failed-captures.mjs';

answerHook('SessionStart', (payload) => {
  const { corpora, pending } = projectPorts(sessionPlace('SessionStart', payload));
  return failureNotice(pending, corpora.root, `node "${APPEND_SCRIPT}" --retry "${corpora.root}"`);
});
