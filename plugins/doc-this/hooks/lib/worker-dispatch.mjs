import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { evaluate as dispatch } from '../doc-this-dispatch-gate.mjs';
import { evaluate as phase } from '../doc-this-phase-gate.mjs';
import { evaluate as checkpoint } from '../doc-this-checkpoint-gate.mjs';
import { evaluate as coverage } from '../doc-this-coverage-gate.mjs';
import { evaluate as artifacts } from '../doc-this-artifact-completeness-gate.mjs';

export const WORKERS = new Set([
  'scout', 'code-analyst', 'archaeologist', 'detective', 'architect',
  'writer', 'reviewer', 'tracer', 'visor', 'data-master', 'design-system',
].map((name) => `doc-this-${name}`));

export const DISPATCH_CHECKS = [dispatch, phase, checkpoint, coverage, artifacts];

export function workerMarker(message, reservedName = '') {
  const text = typeof message === 'string' ? message : '';
  const line = text.split(/\r?\n/, 1)[0];
  const match = /^DOC_THIS_WORKER=(doc-this-[a-z-]+)$/.exec(line);
  if (match && WORKERS.has(match[1])) return { worker: match[1] };
  if (/^[\t ]*DOC_THIS_WORKER=/.test(line)) {
    return { error: 'Put DOC_THIS_WORKER=<worker skill name> on the first line with a supported doc-this worker name.' };
  }
  const named = String(reservedName || '').replaceAll('_', '-').split('/').at(-1);
  if (WORKERS.has(named)) {
    return { error: `Dispatch ${named} with DOC_THIS_WORKER=${named} as the first message line.` };
  }
  return {};
}

export function identityChangeError(previousWorker) {
  return `this agent was started as ${previousWorker}; its worker identity cannot change on continuation.`;
}

export function workerRegistry(dirName, { dirMode } = {}) {
  const pathFor = (sessionId, target) => {
    if (!sessionId || typeof target !== 'string' || !target) return null;
    const hash = createHash('sha256').update(`${sessionId}\0${target}`).digest('hex');
    return join(tmpdir(), dirName, `${hash}.json`);
  };
  return {
    read(sessionId, target) {
      const path = pathFor(sessionId, target);
      if (!path) return null;
      try {
        const value = JSON.parse(readFileSync(path, 'utf8'));
        return WORKERS.has(value.worker) && typeof value.cwd === 'string' ? value : null;
      } catch {
        return null;
      }
    },
    write(sessionId, targets, worker, cwd) {
      if (!sessionId || !Array.isArray(targets) || targets.length === 0) return;
      const mkdirOptions = dirMode === undefined ? { recursive: true } : { recursive: true, mode: dirMode };
      for (const target of targets) {
        const path = pathFor(sessionId, target);
        if (!path) continue;
        mkdirSync(join(tmpdir(), dirName), mkdirOptions);
        const temporary = `${path}.${process.pid}.tmp`;
        writeFileSync(temporary, JSON.stringify({ worker, cwd }), { mode: 0o600 });
        renameSync(temporary, path);
      }
    },
  };
}

export async function runDispatchChecks(workerCtx, { checks = DISPATCH_CHECKS, runCheck = (check, ctx) => check(ctx) } = {}) {
  const decisions = [];
  for (const check of checks) {
    const result = await runCheck(check, workerCtx);
    if (result?.timedOut) return { decisions, timedOut: true };
    const decision = result && 'value' in result ? result.value : result;
    if (!decision) return { decisions, failed: true };
    decisions.push(decision);
    if (decision.code === 2) break;
  }
  return { decisions, timedOut: false, failed: false };
}
