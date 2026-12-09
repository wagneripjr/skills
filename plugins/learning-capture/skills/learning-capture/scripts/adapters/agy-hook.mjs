import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WORKER_MARK } from '../ports/worker.mjs';
import { readInput } from './command-line.mjs';
import { pluginVersion } from './plugin-files.mjs';
import { stateFolder } from './state-folder.mjs';

const AGY_TRUNCATION_RE = /^The tool's output was truncated due to being too long\. You can find the full output in a file at (file:\/\/[^\s]+?)\.(?:\r?\n|$)/;
const AGY_PREVIEW_RE = /^[\s\S]*?Here is a preview with the middle of the output truncated:\r?\n/;
const AGY_EXIT_RE = /^(?:Duration:\s*[^\r\n]+\r?\n)?Command exited with code (\d+)\.(?:\r?\n\r?\n(Command output:\r?\n|No output from the command\.)|\r?\n|$)/;
const AGY_BACKGROUND_RE = /^Tool is running as a background task/i;

function agyText(value) {
  return typeof value === 'string' ? value : '';
}

function agyWithinDir(filePath, rootDir) {
  if (!filePath || !rootDir) return false;
  const base = resolve(rootDir);
  const target = resolve(filePath);
  const prefix = base.endsWith(sep) ? base : `${base}${sep}`;
  return target.startsWith(prefix);
}

export function agyInsideSubagent(payload) {
  const conv = agyText(payload?.conversationId);
  const root = agyText(payload?.rootConversationId);
  return Boolean(conv && root && conv !== root);
}

export function agySessionPlace(payload) {
  const cwd = agyText(payload?.cwd) || (Array.isArray(payload?.workspacePaths) ? agyText(payload.workspacePaths[0]) : '');
  if (!cwd) return null;
  return [cwd, cwd];
}

export function agyCommandResult(payload) {
  const command = agyText(payload?.toolCall?.args?.CommandLine);
  const toolError = agyText(payload?.error).trim();
  const rawResult = agyText(payload?.result);
  if (!rawResult.trim()) {
    return toolError
      ? { command, output: toolError, succeeded: false }
      : { command, output: '', succeeded: undefined };
  }
  const truncated = AGY_TRUNCATION_RE.exec(rawResult);
  const preview = truncated ? rawResult.replace(AGY_PREVIEW_RE, '') : rawResult;
  const header = AGY_EXIT_RE.exec(preview);
  if (!header) {
    if (AGY_BACKGROUND_RE.test(preview.trim())) return { command, output: '', succeeded: undefined };
    return toolError
      ? { command, output: toolError, succeeded: false }
      : { command, output: '', succeeded: undefined };
  }
  const exitCode = Number(header[1]);
  if (!Number.isInteger(exitCode)) return { command, output: '', succeeded: undefined };
  if (exitCode === 0 && toolError !== '') return { command, output: '', succeeded: undefined };

  let body = preview;
  let matched = header;
  if (truncated) {
    let persisted = null;
    try { persisted = fileURLToPath(truncated[1]); } catch {}
    const artifactRoot = agyText(payload?.artifactDirectoryPath);
    if (persisted && agyWithinDir(persisted, artifactRoot) && existsSync(persisted)) {
      try {
        const full = readFileSync(persisted, 'utf8');
        const fullHeader = AGY_EXIT_RE.exec(full);
        if (fullHeader && Number(fullHeader[1]) === exitCode) {
          body = full;
          matched = fullHeader;
        }
      } catch {}
    }
  }
  const marker = matched[2] ?? '';
  const output = marker === 'No output from the command.' ? '' : body.slice(matched[0].length);
  return { command, output, succeeded: exitCode === 0 };
}

function agyNudgeFile(conversationId) {
  if (!conversationId) return null;
  return join(stateFolder().ofSession(conversationId), 'agy-nudges.json');
}

export function agyQueueNudge(conversationId, message) {
  const file = agyNudgeFile(conversationId);
  if (!file || typeof message !== 'string' || !message.trim()) return;
  const state = stateFolder();
  let existing = [];
  if (existsSync(file)) {
    try {
      const parsed = state.readJson(file);
      if (Array.isArray(parsed)) existing = parsed.filter((item) => typeof item === 'string' && item.trim() !== '');
    } catch {}
  }
  state.writeJson(file, [...existing, message]);
}

export function agyDrainNudges(conversationId) {
  const file = agyNudgeFile(conversationId);
  if (!file || !existsSync(file)) return [];
  const state = stateFolder();
  let items = [];
  try {
    const parsed = state.readJson(file);
    if (Array.isArray(parsed)) items = parsed.filter((item) => typeof item === 'string' && item.trim() !== '');
  } catch {}
  try { rmSync(file, { force: true }); } catch {}
  return items;
}

export function agyInjectOutput(messages) {
  const clean = (Array.isArray(messages) ? messages : []).filter((text) => typeof text === 'string' && text.trim() !== '');
  if (clean.length === 0) return {};
  return { injectSteps: [{ systemMessage: { systemMessage: clean.join('\n\n') } }] };
}

export function agyRunHook(handler) {
  if (process.argv.includes('--version')) {
    process.stdout.write(`${pluginVersion()}\n`);
    return;
  }
  const eventArg = process.argv[2] ?? '';
  let output = {};
  try {
    if (!process.env[WORKER_MARK]) {
      const raw = JSON.parse(readInput());
      if (raw !== null && typeof raw === 'object' && !Array.isArray(raw)) {
        const event = eventArg || agyText(raw.hookEventName);
        const result = handler(event, raw);
        if (result && typeof result === 'object') output = result;
      }
    }
  } catch {
    output = {};
  }
  process.stdout.write(`${JSON.stringify(output)}\n`);
}
