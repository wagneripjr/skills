import { spawnSync } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { worker, WORKER_MARK, WORKER_TIMEOUT_MS } from '../ports/worker.mjs';

export const MODEL = 'haiku';

export function workerArgv({ instructions, schema, model = MODEL }) {
  return [
    '-p',
    '--model', model,
    '--effort', 'medium',
    '--safe-mode',
    '--permission-mode', 'default',
    '--settings', '{"disableAllHooks":true,"outputStyle":"default"}',
    '--strict-mcp-config',
    '--tools', '',
    '--no-session-persistence',
    '--system-prompt', instructions,
    '--output-format', 'json',
    '--json-schema', JSON.stringify(schema),
  ];
}

function answerOf(run) {
  if (run.error && run.error.code !== 'EPIPE') throw new Error(run.error.code === 'ENOENT' ? 'the claude command was not found' : `claude did not finish: ${run.error.message}`);
  let answer;
  try {
    const output = JSON.parse(run.stdout);
    answer = Array.isArray(output) ? output.find((item) => item.type === 'result') : output;
  } catch {
    throw new Error(`claude exited ${run.status}: ${(run.stderr || run.stdout).trim().slice(0, 300)}`);
  }
  if (run.status !== 0 || answer?.is_error || !Array.isArray(answer?.structured_output?.entries)) {
    throw new Error(`claude exited ${run.status} without proposals: ${String((answer?.is_error && answer.result) || run.stderr).trim().slice(0, 300)}`);
  }
  return answer;
}

export function claudeClient({ cwd, ...request }) {
  return worker({
    propose(input) {
      const { CLAUDECODE: _nested, ...inherited } = process.env;
      mkdirSync(cwd, { recursive: true });
      const answer = answerOf(spawnSync('claude', workerArgv(request), {
        cwd,
        env: { ...inherited, [WORKER_MARK]: '1', CLAUDE_CODE_DISABLE_ATTACHMENTS: '1' },
        input,
        encoding: 'utf8',
        timeout: WORKER_TIMEOUT_MS,
        killSignal: 'SIGKILL',
        maxBuffer: 1 << 26,
        windowsHide: true,
      }));
      return { entries: answer.structured_output.entries, usage: answer.usage, models: Object.keys(answer.modelUsage ?? {}) };
    },
  });
}
