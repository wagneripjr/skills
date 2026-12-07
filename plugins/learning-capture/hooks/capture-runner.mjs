#!/usr/bin/env node
import { runCommand } from '../skills/learning-capture/scripts/adapters/command-line.mjs';
import { sessionPorts } from '../skills/learning-capture/scripts/compose.mjs';
import { captureSession } from '../skills/learning-capture/scripts/core/capture-session.mjs';

runCommand(import.meta.url, {
  usage: 'usage: capture-runner.mjs <project-root> <session-id> <transcript>',
  main([root, sessionId, transcript, ...rest]) {
    if (!transcript || rest.length > 0) return undefined;
    captureSession(sessionPorts([root, root], sessionId, transcript));
    return { outcomes: [] };
  },
});
