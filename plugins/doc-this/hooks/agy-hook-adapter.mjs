#!/usr/bin/env node
import {
  closeSync,
  constants,
  existsSync,
  fstatSync,
  lstatSync,
  openSync,
  readSync,
  realpathSync,
} from 'node:fs';
import { isAbsolute, join, relative, resolve, sep } from 'node:path';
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
import { VERSION, bypassActive, resolveProject, statePath } from './lib/doc-this-checks.mjs';
import {
  DISPATCH_CHECKS,
  identityChangeError,
  runDispatchChecks,
  workerMarker,
  workerRegistry,
} from './lib/worker-dispatch.mjs';
import { evaluate as describe } from './doc-this-describe-only-gate.mjs';
import { evaluate as promote } from './doc-this-promote-warning.mjs';

export const MAX_APPEND_PROJECTION_BYTES = 1024 * 1024;
const ADVISORY_NS = 'agy-doc-this';
const DEFAULT_CHECK_TIMEOUT_MS = 2000;
const DEFAULT_TOTAL_TIMEOUT_MS = 7000;
const registry = workerRegistry('agy-doc-this-agents', { dirMode: 0o700 });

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

function governedProjectRoot(edit, baseCtx) {
  if (bypassActive(baseCtx.sessionId, baseCtx.host)) return null;
  const filePath = edit.file_path || '';
  if (!filePath) return null;
  let projectRoot = resolveProject(filePath, baseCtx.cwd);
  if (!projectRoot && baseCtx.cwd && statePath(baseCtx.cwd)) projectRoot = baseCtx.cwd;
  if (!projectRoot) return null;
  const absFilePath = isAbsolute(filePath) ? resolve(filePath) : resolve(baseCtx.cwd, filePath);
  const rel = relative(projectRoot, absFilePath).split(sep).join('/');
  return /^(\.doc-this-sdd|_doc_this_sdd)\//.test(rel) ? projectRoot : null;
}

function readBoundedUtf8(filePath, maxBytes) {
  const flags = constants.O_RDONLY | (constants.O_NOFOLLOW || 0);
  let fd;
  try {
    fd = openSync(filePath, flags);
    const st = fstatSync(fd);
    if (!st.isFile() || st.size > maxBytes) return null;
    const buf = Buffer.allocUnsafe(maxBytes + 1);
    let total = 0;
    while (total <= maxBytes) {
      const n = readSync(fd, buf, total, buf.length - total, null);
      if (n === 0) break;
      total += n;
    }
    if (total > maxBytes) return null;
    return buf.subarray(0, total).toString('utf8');
  } catch {
    return null;
  } finally {
    if (fd !== undefined) {
      try { closeSync(fd); } catch {}
    }
  }
}

function projectEditForDescribe(edit, baseCtx) {
  if (edit.operation !== 'append') return { ok: true, toolInput: edit };
  const projectRoot = governedProjectRoot(edit, baseCtx);
  if (!projectRoot) return { ok: true, toolInput: edit };
  if (edit.content === '') return { ok: true, toolInput: edit };
  if (!baseCtx.cwd) return { ok: false, toolInput: edit };
  let realWorkspace;
  let realProjectRoot;
  try {
    realWorkspace = realpathSync(baseCtx.cwd);
    realProjectRoot = realpathSync(projectRoot);
  } catch {
    return { ok: false, toolInput: edit };
  }
  const absCwd = resolve(baseCtx.cwd);
  const absFile = resolve(absCwd, edit.file_path);
  let relFromWorkspace = relative(absCwd, absFile);
  if (!relFromWorkspace || relFromWorkspace === '.' || relFromWorkspace.startsWith('..') || isAbsolute(relFromWorkspace)) {
    relFromWorkspace = relative(realWorkspace, absFile);
  }
  if (!relFromWorkspace || relFromWorkspace === '.' || relFromWorkspace.startsWith('..') || isAbsolute(relFromWorkspace)) {
    return { ok: false, toolInput: edit };
  }
  const segments = relFromWorkspace.split(sep).filter(Boolean);
  if (segments.length === 0) return { ok: false, toolInput: edit };
  let cur = realWorkspace;
  for (let i = 0; i < segments.length; i += 1) {
    cur = join(cur, segments[i]);
    let st;
    try {
      st = lstatSync(cur);
    } catch (err) {
      if (err?.code === 'ENOENT') return { ok: true, toolInput: edit };
      return { ok: false, toolInput: edit };
    }
    if (st.isSymbolicLink()) return { ok: false, toolInput: edit };
    const isLast = i === segments.length - 1;
    if (!isLast && !st.isDirectory()) return { ok: false, toolInput: edit };
    if (isLast && (!st.isFile() || st.size > MAX_APPEND_PROJECTION_BYTES)) {
      return { ok: false, toolInput: edit };
    }
  }
  const stagedRel = relative(realProjectRoot, cur).split(sep).join('/');
  if (!/^(\.doc-this-sdd|_doc_this_sdd)\//.test(stagedRel)) {
    return { ok: false, toolInput: edit };
  }
  const existing = readBoundedUtf8(cur, MAX_APPEND_PROJECTION_BYTES);
  if (existing === null) return { ok: false, toolInput: edit };
  return { ok: true, toolInput: { ...edit, content: existing + edit.content } };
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
  const deadline = Number.isFinite(options.deadline) ? Number(options.deadline) : Date.now() + totalTimeoutMs;
  if (Date.now() >= deadline) return agyAllow();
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
      if (Date.now() >= deadline) return agyAllow();
      const projected = projectEditForDescribe(edit, baseCtx);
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
  const deadline = Date.now() + DEFAULT_TOTAL_TIMEOUT_MS;
  let output = eventArg === 'PreToolUse' ? agyAllow() : {};
  try {
    const stdinBudget = Math.min(DEFAULT_CHECK_TIMEOUT_MS, deadline - Date.now());
    const stdinResult = await runWithBudget(() => readStdinJson(), stdinBudget);
    if (!stdinResult.timedOut && stdinResult.value?.ok) {
      output = await evaluate(stdinResult.value.value, eventArg, { deadline });
    }
  } catch {
    output = eventArg === 'PreToolUse' ? agyAllow() : {};
  }
  process.stdin.destroy();
  process.stdout.on('error', () => process.exit(0));
  process.stdout.write(`${JSON.stringify(output)}\n`, () => process.exit(0));
}
