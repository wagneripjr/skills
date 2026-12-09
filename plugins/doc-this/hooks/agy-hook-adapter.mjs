#!/usr/bin/env node
import { existsSync, readFileSync, realpathSync } from 'node:fs';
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
import {
  DISPATCH_CHECKS,
  identityChangeError,
  runDispatchChecks,
  workerMarker,
  workerRegistry,
} from './lib/worker-dispatch.mjs';
import { evaluate as describe } from './doc-this-describe-only-gate.mjs';
import { evaluate as promote } from './doc-this-promote-warning.mjs';

const ADVISORY_NS = 'agy-doc-this';
const DEFAULT_CHECK_TIMEOUT_MS = 2000;
const DEFAULT_TOTAL_TIMEOUT_MS = 7000;
const registry = workerRegistry('agy-doc-this-agents');

function agyDeny(reason) {
  return { decision: 'deny', reason: String(reason ?? '') };
}

function agyAllow() {
  return { decision: 'allow' };
}

function collectContext(decision) {
  return decision?.output?.hookSpecificOutput?.additionalContext || '';
}

function runWithBudget(fn, ms) {
  if (!(ms > 0)) return Promise.resolve({ timedOut: true, value: null });
  return new Promise((resolve) => {
    let settled = false;
    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      resolve({ timedOut: true, value: null });
    }, ms);
    timer.unref();
    Promise.resolve()
      .then(fn)
      .then(
        (value) => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          resolve({ timedOut: false, value });
        },
        () => {
          if (settled) return;
          settled = true;
          clearTimeout(timer);
          resolve({ timedOut: false, value: null });
        },
      );
  });
}

function projectEditForDescribe(edit) {
  if (edit.operation !== 'append') return { ok: true, toolInput: edit };
  if (!existsSync(edit.file_path)) return { ok: true, toolInput: edit };
  try {
    const existing = readFileSync(edit.file_path, 'utf8');
    return { ok: true, toolInput: { ...edit, content: existing + edit.content } };
  } catch {
    return { ok: false, toolInput: edit };
  }
}

export async function evaluate(input, eventArg = '', options = {}) {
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
    if (!cwd) return {};
    const ids = agySpawnedIdsOf(safe.result);
    if (ids.length === 0) return {};
    const calls = agySubagentCallsOf(safe);
    for (let i = 0; i < calls.length; i += 1) {
      const tag = workerMarker(calls[i].prompt, calls[i].role || calls[i].typeName);
      if (!tag.worker) continue;
      const targetIds = calls.length === 1 ? ids : ids[i] ? [ids[i]] : [];
      registry.write(sessionId, targetIds, tag.worker, cwd);
    }
    return {};
  }

  if (event !== 'PreToolUse') return {};

  const checkTimeoutMs = Number(options.checkTimeoutMs) > 0 ? Number(options.checkTimeoutMs) : DEFAULT_CHECK_TIMEOUT_MS;
  const totalTimeoutMs = Number(options.totalTimeoutMs) > 0 ? Number(options.totalTimeoutMs) : DEFAULT_TOTAL_TIMEOUT_MS;
  const dispatchChecks = Array.isArray(options.dispatchChecks) ? options.dispatchChecks : DISPATCH_CHECKS;
  const describeCheck = typeof options.describeCheck === 'function' ? options.describeCheck : describe;
  const promoteCheck = typeof options.promoteCheck === 'function' ? options.promoteCheck : promote;
  const deadline = Date.now() + totalTimeoutMs;
  const runBounded = (check, ctx) => {
    const remaining = deadline - Date.now();
    return runWithBudget(() => check(ctx), Math.min(checkTimeoutMs, remaining));
  };

  const baseCtx = { sessionId, cwd, host: 'agy', toolInput: {} };

  if (tool === 'invoke_subagent') {
    if (!cwd) return agyAllow();
    const advisories = [];
    for (const call of agySubagentCallsOf(safe)) {
      const tag = workerMarker(call.prompt, call.role || call.typeName);
      if (tag.error) return agyDeny(`doc-this Antigravity dispatch: ${tag.error}`);
      if (!tag.worker) continue;
      const workerCtx = { ...baseCtx, toolInput: { skill: `doc-this:${tag.worker}` } };
      const outcome = await runDispatchChecks(workerCtx, { checks: dispatchChecks, runCheck: runBounded });
      if (outcome.timedOut || outcome.failed) return agyAllow();
      const blocked = outcome.decisions.find((decision) => decision.code === 2);
      if (blocked) {
        return agyDeny(blocked.output?.hookSpecificOutput?.permissionDecisionReason || 'doc-this gate denied worker dispatch');
      }
      for (const decision of outcome.decisions) {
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
    const previous = registry.read(sessionId, call.recipient);
    if (tag.error) return agyDeny(`doc-this Antigravity dispatch: ${tag.error}`);
    if (previous && tag.worker && previous.worker !== tag.worker) {
      return agyDeny(`doc-this Antigravity dispatch: ${identityChangeError(previous.worker)}`);
    }
    const worker = previous?.worker || tag.worker;
    if (!worker) return agyAllow();
    const effectiveCwd = previous?.cwd || cwd;
    if (!effectiveCwd) return agyAllow();
    const workerCtx = { ...baseCtx, cwd: effectiveCwd, toolInput: { skill: `doc-this:${worker}` } };
    const outcome = await runDispatchChecks(workerCtx, { checks: dispatchChecks, runCheck: runBounded });
    if (outcome.timedOut || outcome.failed) return agyAllow();
    const blocked = outcome.decisions.find((decision) => decision.code === 2);
    if (blocked) {
      return agyDeny(blocked.output?.hookSpecificOutput?.permissionDecisionReason || 'doc-this gate denied worker continuation');
    }
    const advisories = outcome.decisions.map(collectContext).filter(Boolean);
    enqueueAgyAdvisories(ADVISORY_NS, sessionId, advisories);
    return agyAllow();
  }

  if (tool === 'write_file' || tool === 'edit_file') {
    const edits = agyEditsOf(safe);
    if (edits.length === 0) return agyAllow();
    const advisories = [];
    const promoted = new Set();
    for (const edit of edits) {
      const projected = projectEditForDescribe(edit);
      if (projected.ok) {
        const describeOutcome = await runBounded(describeCheck, { ...baseCtx, toolInput: projected.toolInput });
        if (describeOutcome.timedOut || !describeOutcome.value) return agyAllow();
        if (describeOutcome.value.code === 2) {
          return agyDeny(describeOutcome.value.output?.hookSpecificOutput?.permissionDecisionReason || 'describe-only pact violation');
        }
      }
      if (!promoted.has(edit.file_path)) {
        promoted.add(edit.file_path);
        const promoteOutcome = await runBounded(promoteCheck, { ...baseCtx, toolInput: edit });
        if (promoteOutcome.timedOut) return agyAllow();
        const advisory = collectContext(promoteOutcome.value);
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
    const stdinResult = await runWithBudget(() => readStdinJson(), DEFAULT_CHECK_TIMEOUT_MS);
    if (!stdinResult.timedOut && stdinResult.value?.ok) {
      output = await evaluate(stdinResult.value.value, eventArg);
    }
  } catch {
    output = eventArg === 'PreToolUse' ? agyAllow() : {};
  }
  process.stdout.write(`${JSON.stringify(output)}\n`);
}
