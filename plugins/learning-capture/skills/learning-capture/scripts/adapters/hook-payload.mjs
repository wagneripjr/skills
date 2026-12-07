import { WORKER_MARK } from '../ports/worker.mjs';
import { readInput } from './command-line.mjs';

export const insideSubagent = (payload) => Boolean(payload.agent_id || payload.agent_type);

export function sessionPlace(event, payload) {
  const opened = process.env.CLAUDE_PROJECT_DIR || (event === 'PostToolUse' ? undefined : payload.cwd);
  return [opened ?? payload.cwd ?? process.cwd(), opened];
}

function succeeded(response) {
  const exit = response.exit_code ?? response.exitCode ?? '';
  if (exit !== '') return String(exit) === '0';
  const flag = String(response.isError ?? response.is_error);
  return flag === 'true' || flag === 'false' ? flag === 'false' : undefined;
}

export function commandResult({ tool_input: input, tool_response: response }) {
  const text = (value) => (typeof value === 'string' ? value : '');
  const command = text(input?.command);
  if (typeof response === 'string') return { command, output: response, succeeded: undefined };
  return { command, output: text(response?.stdout) + text(response?.stderr), succeeded: succeeded(response ?? {}) };
}

export function answerHook(event, context) {
  let additionalContext = null;
  try {
    if (!process.env[WORKER_MARK]) additionalContext = context(JSON.parse(readInput())) ?? null;
  } catch {
    additionalContext = null;
  }
  const output = additionalContext === null ? {} : { hookSpecificOutput: { hookEventName: event, additionalContext } };
  process.stdout.write(`${JSON.stringify(output)}\n`);
}
