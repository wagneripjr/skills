#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  agyEditsOf,
  agySpawnedIdsOf,
  agySubagentCallsOf,
  drainAgyAdvisories,
  enqueueAgyAdvisories,
  injectStepsOf,
  readStdinJson,
  sessionCwdOf,
} from './lib/agy-tools.mjs';
import { VERSION } from './lib/doc-this-checks.mjs';
import { evaluate as dispatch } from './doc-this-dispatch-gate.mjs';
import { evaluate as phase } from './doc-this-phase-gate.mjs';
import { evaluate as checkpoint } from './doc-this-checkpoint-gate.mjs';
import { evaluate as coverage } from './doc-this-coverage-gate.mjs';
import { evaluate as artifacts } from './doc-this-artifact-completeness-gate.mjs';
import { evaluate as describe } from './doc-this-describe-only-gate.mjs';
import { evaluate as promote } from './doc-this-promote-warning.mjs';

const WORKERS = new Set([
  'scout', 'code-analyst', 'archaeologist', 'detective', 'architect',
  'writer', 'reviewer', 'tracer', 'visor', 'data-master', 'design-system',
].map((name) => `doc-this-${name}`));

const DISPATCH_CHECKS = [dispatch, phase, checkpoint, coverage, artifacts];
const ADVISORY_NS = 'agy-doc-this';

function normalizeReservedName(value) {
  return String(value ?? '').trim().toLowerCase().replace(/[\s_]+/g, '-').split('/').at(-1) ?? '';
}

function workerMarker(text, role = '', typeName = '') {
  const line = (typeof text === 'string' ? text : '').split(/\r?\n/, 1)[0];
  const match = /^DOC_THIS_WORKER=(doc-this-[a-z-]+)$/.exec(line);
  if (match && WORKERS.has(match[1])) return { worker: match[1] };
  if (/^[\t ]*DOC_THIS_WORKER=/.test(line)) {
    return { error: 'Put DOC_THIS_WORKER=<worker skill name> on the first line with a supported doc-this worker name.' };
  }
  for (const candidate of [role, typeName]) {
    const normalized = normalizeReservedName(candidate);
    if (WORKERS.has(normalized)) {
      return { error: `Dispatch ${normalized} with DOC_THIS_WORKER=${normalized} as the first prompt line.` };
    }
  }
  return {};
}

function registryPath(sessionId, target) {
  if (!sessionId || typeof target !== 'string' || !target) return null;
  const hash = createHash('sha256').update(`${sessionId}\0${target}`).digest('hex');
  return join(tmpdir(), 'agy-doc-this-agents', `${hash}.json`);
}

function registered(sessionId, target) {
  const path = registryPath(sessionId, target);
  if (!path) return null;
  try {
    const value = JSON.parse(readFileSync(path, 'utf8'));
    return WORKERS.has(value.worker) && typeof value.cwd === 'string' ? value : null;
  } catch {
    return null;
  }
}

function remember(sessionId, ids, worker, cwd) {
  if (!sessionId || !Array.isArray(ids) || ids.length === 0) return;
  for (const id of ids) {
    const path = registryPath(sessionId, id);
    if (!path) continue;
    mkdirSync(join(tmpdir(), 'agy-doc-this-agents'), { recursive: true, mode: 0o700 });
    const temporary = `${path}.${process.pid}.tmp`;
    writeFileSync(temporary, JSON.stringify({ worker, cwd }), { mode: 0o600 });
    renameSync(temporary, path);
  }
}

function agyDeny(reason) {
  return { decision: 'deny', reason: String(reason ?? '') };
}

function agyAllow() {
  return { decision: 'allow' };
}

function collectContext(decision) {
  return decision?.output?.hookSpecificOutput?.additionalContext || '';
}

export async function evaluate(input, eventArg = '') {
  const safe = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  const event = eventArg || (typeof safe.hookEventName === 'string' ? safe.hookEventName : '');
  const sessionId = typeof safe.conversationId === 'string' ? safe.conversationId : '';
  const cwd = sessionCwdOf(safe);

  if (event === 'PreInvocation') {
    return injectStepsOf(drainAgyAdvisories(ADVISORY_NS, sessionId));
  }

  const tool = typeof safe.toolCall?.name === 'string' ? safe.toolCall.name : '';

  if (event === 'PostToolUse') {
    if (tool !== 'invoke_subagent') return {};
    if (typeof safe.error === 'string' && safe.error.trim() !== '') return {};
    const ids = agySpawnedIdsOf(safe.result);
    if (ids.length === 0) return {};
    const calls = agySubagentCallsOf(safe);
    for (let i = 0; i < calls.length; i += 1) {
      const tag = workerMarker(calls[i].prompt, calls[i].role, calls[i].typeName);
      if (!tag.worker) continue;
      const targetIds = calls.length === 1 ? ids : ids[i] ? [ids[i]] : [];
      remember(sessionId, targetIds, tag.worker, cwd);
    }
    return {};
  }

  if (event !== 'PreToolUse') return {};

  const baseCtx = { sessionId, cwd, host: 'agy', toolInput: {} };

  if (tool === 'invoke_subagent') {
    const advisories = [];
    for (const call of agySubagentCallsOf(safe)) {
      const tag = workerMarker(call.prompt, call.role, call.typeName);
      if (tag.error) return agyDeny(`doc-this Antigravity dispatch: ${tag.error}`);
      if (!tag.worker) continue;
      const workerCtx = { ...baseCtx, toolInput: { skill: `doc-this:${tag.worker}` } };
      for (const check of DISPATCH_CHECKS) {
        const decision = await check(workerCtx);
        if (decision.code === 2) {
          return agyDeny(decision.output?.hookSpecificOutput?.permissionDecisionReason || 'doc-this gate denied worker dispatch');
        }
        const ctx = collectContext(decision);
        if (ctx) advisories.push(ctx);
      }
    }
    enqueueAgyAdvisories(ADVISORY_NS, sessionId, advisories);
    return agyAllow();
  }

  if (tool === 'send_message') {
    const [call] = agySubagentCallsOf(safe);
    if (!call) return agyAllow();
    const tag = workerMarker(call.message);
    const previous = registered(sessionId, call.recipient);
    if (tag.error) return agyDeny(`doc-this Antigravity dispatch: ${tag.error}`);
    if (previous && tag.worker && previous.worker !== tag.worker) {
      return agyDeny(
        `doc-this Antigravity dispatch: this subagent was started as ${previous.worker}; its worker identity cannot change on continuation.`,
      );
    }
    const worker = previous?.worker || tag.worker;
    if (!worker) return agyAllow();
    const workerCtx = { ...baseCtx, cwd: previous?.cwd || cwd, toolInput: { skill: `doc-this:${worker}` } };
    const advisories = [];
    for (const check of DISPATCH_CHECKS) {
      const decision = await check(workerCtx);
      if (decision.code === 2) {
        return agyDeny(decision.output?.hookSpecificOutput?.permissionDecisionReason || 'doc-this gate denied worker continuation');
      }
      const ctx = collectContext(decision);
      if (ctx) advisories.push(ctx);
    }
    enqueueAgyAdvisories(ADVISORY_NS, sessionId, advisories);
    return agyAllow();
  }

  if (tool === 'write_file' || tool === 'edit_file') {
    const edits = agyEditsOf(safe);
    if (edits.length === 0) return agyAllow();
    const advisories = [];
    const promoted = new Set();
    for (const edit of edits) {
      const editCtx = { ...baseCtx, toolInput: edit };
      const decision = await describe(editCtx);
      if (decision.code === 2) {
        return agyDeny(decision.output?.hookSpecificOutput?.permissionDecisionReason || 'describe-only pact violation');
      }
      if (!promoted.has(edit.file_path)) {
        promoted.add(edit.file_path);
        const advisory = collectContext(await promote(editCtx));
        if (advisory) advisories.push(advisory);
      }
    }
    enqueueAgyAdvisories(ADVISORY_NS, sessionId, advisories);
    return agyAllow();
  }

  return agyAllow();
}

if (process.argv[1] && existsSync(process.argv[1]) && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  if (process.argv.includes('--version')) {
    process.stdout.write(`${VERSION}\n`);
    process.exit(0);
  }
  const eventArg = process.argv[2] ?? '';
  let output = eventArg === 'PreToolUse' ? agyAllow() : {};
  try {
    const parsed = await readStdinJson();
    if (parsed.ok) {
      output = await evaluate(parsed.value, eventArg);
    }
  } catch {
    output = eventArg === 'PreToolUse' ? agyAllow() : {};
  }
  process.stdout.write(`${JSON.stringify(output)}\n`);
}
