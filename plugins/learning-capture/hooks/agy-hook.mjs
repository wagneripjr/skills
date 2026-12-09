#!/usr/bin/env node
import {
  agyCommandResult,
  agyDrainNudges,
  agyInjectSteps,
  agyInsideSubagent,
  agyQueueNudge,
  agyRunHook,
  agySessionPlace,
} from '../skills/learning-capture/scripts/adapters/agy-hook.mjs';
import { APPEND_SCRIPT } from '../skills/learning-capture/scripts/adapters/plugin-files.mjs';
import { projectPorts } from '../skills/learning-capture/scripts/compose.mjs';
import { failureNotice } from '../skills/learning-capture/scripts/core/failed-captures.mjs';
import { faultNudge } from '../skills/learning-capture/scripts/core/fault-nudge.mjs';

agyRunHook((event, payload) => {
  const conversationId = typeof payload.conversationId === 'string' ? payload.conversationId : '';

  if (event === 'PreInvocation') {
    return agyInjectSteps(agyDrainNudges(conversationId));
  }

  const place = agySessionPlace(payload);
  if (!place) return {};

  if (event === 'SessionStart') {
    const { corpora, pending } = projectPorts(place);
    const notice = failureNotice(pending, corpora.root, `node "${APPEND_SCRIPT}" --retry "${corpora.root}"`);
    return notice ? agyInjectSteps([notice]) : {};
  }

  if (event === 'PostToolUse') {
    if (payload.toolCall?.name !== 'run_command') return {};
    const { corpora } = projectPorts(place);
    const nudge = faultNudge(
      { ...agyCommandResult(payload), insideSubagent: agyInsideSubagent(payload) },
      corpora,
      { includeCommand: false },
    );
    if (nudge) agyQueueNudge(conversationId, nudge);
    return {};
  }

  return {};
});
