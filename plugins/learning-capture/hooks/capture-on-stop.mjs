#!/usr/bin/env node
import { startDetached } from '../skills/learning-capture/scripts/adapters/detached-node.mjs';
import { answerHook, sessionPlace } from '../skills/learning-capture/scripts/adapters/hook-payload.mjs';
import { sessionPorts } from '../skills/learning-capture/scripts/compose.mjs';
import { captureIsDue } from '../skills/learning-capture/scripts/core/capture-session.mjs';

answerHook('Stop', (payload) => {
  const { session_id: sessionId, transcript_path: transcript } = payload;
  if (!sessionId || !transcript || payload.agent_id) return;
  const ports = sessionPorts(sessionPlace('Stop', payload), sessionId, transcript);
  const { root } = ports.corpora;
  if (captureIsDue(ports)) startDetached(new URL('./capture-runner.mjs', import.meta.url), [root, sessionId, transcript], root);
});
