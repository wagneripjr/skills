#!/usr/bin/env node
import { answerHook, commandResult, insideSubagent, sessionPlace } from '../skills/learning-capture/scripts/adapters/hook-payload.mjs';
import { projectPorts } from '../skills/learning-capture/scripts/compose.mjs';
import { faultNudge } from '../skills/learning-capture/scripts/core/fault-nudge.mjs';

answerHook('PostToolUse', (payload) => {
  const { corpora } = projectPorts(sessionPlace('PostToolUse', payload));
  return faultNudge({ ...commandResult(payload), insideSubagent: insideSubagent(payload) }, corpora);
});
