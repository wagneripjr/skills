#!/usr/bin/env node
import { spawn } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Harness, runNode } from './lib/harness.mjs';
import { registeredAgyCommand } from './lib/agy-hooks.mjs';
import { MAX_APPEND_PROJECTION_BYTES, evaluate as evaluateAgy } from '../plugins/doc-this/hooks/agy-hook-adapter.mjs';
import { evaluate as dispatchGate } from '../plugins/doc-this/hooks/doc-this-dispatch-gate.mjs';
import { evaluate as phaseGate } from '../plugins/doc-this/hooks/doc-this-phase-gate.mjs';
import { evaluate as checkpointGate } from '../plugins/doc-this/hooks/doc-this-checkpoint-gate.mjs';
import { evaluate as coverageGate } from '../plugins/doc-this/hooks/doc-this-coverage-gate.mjs';
import { evaluate as artifactGate } from '../plugins/doc-this/hooks/doc-this-artifact-completeness-gate.mjs';
import { evaluate as describeGate } from '../plugins/doc-this/hooks/doc-this-describe-only-gate.mjs';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const PLUGIN = join(ROOT, 'plugins/doc-this');
const h = new Harness('Antigravity doc-this native hook contracts');
const WORK = h.mkTemp('agy-doc-this-');
const TEMP = join(WORK, 'tmp');
const AGY_HOME = join(WORK, 'agy-home');
mkdirSync(TEMP);
const SENTINEL = 'AGY_SECRET_ENV_SENTINEL_DO_NOT_LEAK_7741';
const env = { AGY_HOME, TMPDIR: TEMP, TEMP, TMP: TEMP, AGY_TEST_SECRET: SENTINEL };
const conv = `agy-doc-this-conv-${process.pid}`;
const withChildTmp = async (fn) => {
  const saved = { TMPDIR: process.env.TMPDIR, TEMP: process.env.TEMP, TMP: process.env.TMP, AGY_HOME: process.env.AGY_HOME };
  Object.assign(process.env, { TMPDIR: TEMP, TEMP, TMP: TEMP, AGY_HOME });
  try { return await fn(); } finally {
    for (const [k, v] of Object.entries(saved)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
};

const write = (path, value) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, typeof value === 'string' ? value : JSON.stringify(value));
};
const state = (root, value) => write(join(root, '.doc-this/state.json'), value);
const complete = {
  phase: 'analysis',
  doc_level: 'standard',
  database_ownership: 'owned',
  checkpoints: { scout: true, code_analyst: true, detective: true, architect: true, writer: true },
};
const project = (name, value) => {
  const root = join(WORK, name);
  mkdirSync(root);
  if (value) state(root, value);
  return root;
};

const fire = (event, root, tool, args, extra = {}) => {
  const cmd = registeredAgyCommand(PLUGIN, 'doc-this', event, tool);
  const payload = {
    hookEventName: event,
    conversationId: conv,
    rootConversationId: conv,
    cwd: root,
    workspacePaths: root ? [root] : [],
    ...(tool ? { toolCall: { id: 'call_1', name: tool, args } } : {}),
    ...extra,
  };
  const result = runNode(cmd.script, {
    cwd: PLUGIN,
    env,
    args: cmd.args,
    input: JSON.stringify(payload),
  });
  let output;
  try { output = JSON.parse(result.stdout); } catch { h.bad(`${event} emits valid JSON`, result.stdout); output = {}; }
  h.equal(`${event}/${tool || 'lifecycle'} exits 0`, result.code, 0);
  h.check(`${event}/${tool || 'lifecycle'} leaks no env secret to stdout/stderr`,
    !result.stdout.includes(SENTINEL) && !result.stderr.includes(SENTINEL));
  return output;
};

const spawnWorker = (root, worker, extra = {}) => fire(
  'PreToolUse', root, 'invoke_subagent',
  { TypeName: 'self', Role: 'Doc-This Worker', Prompt: `DOC_THIS_WORKER=${worker}\nRead the worker instructions.` },
  extra,
);
const denied = (label, res, fragment) =>
  h.check(label, res.decision === 'deny' && (!fragment || String(res.reason || '').includes(fragment)), JSON.stringify(res));
const deniedExact = (label, res, expectedDecision) =>
  h.equal(label, `${res.decision}:${res.reason}`, `deny:${expectedDecision.output.hookSpecificOutput.permissionDecisionReason}`);
const allowed = (label, res) =>
  h.check(label, res.decision === 'allow', JSON.stringify(res));

h.section('Worker dispatch gates on invoke_subagent');
const absent = project('no-state');
for (const worker of ['scout', 'code-analyst', 'archaeologist', 'detective', 'architect', 'writer', 'reviewer']) {
  const expected = await withChildTmp(() => dispatchGate({ sessionId: conv, cwd: absent, host: 'agy', toolInput: { skill: `doc-this:doc-this-${worker}` } }));
  deniedExact(`${worker} denied without anchor with exact evaluator reason`, spawnWorker(absent, `doc-this-${worker}`), expected);
}
allowed('optional tracer allowed without anchor', spawnWorker(absent, 'doc-this-tracer'));
allowed('ordinary unrelated subagent allowed', fire('PreToolUse', absent, 'invoke_subagent', {
  TypeName: 'research', Role: 'Code Explorer', Prompt: 'Inspect README.md.',
}));
allowed('prose role title without marker is allowed like Codex', fire('PreToolUse', absent, 'invoke_subagent', {
  TypeName: 'self', Role: 'Doc This Writer', Prompt: 'Inspect README.md.',
}));
allowed('missing cwd and workspacePaths allows instead of evaluating plugin directory', fire('PreToolUse', '', 'invoke_subagent', {
  TypeName: 'self', Role: 'Worker', Prompt: 'DOC_THIS_WORKER=doc-this-writer\nWrite specs.',
}, { cwd: '', workspacePaths: [] }));
denied('reserved worker identifier Role without marker denied', fire('PreToolUse', absent, 'invoke_subagent', {
  TypeName: 'self', Role: 'doc-this-writer', Prompt: 'Write specs.',
}), 'first message line');
denied('unknown marked worker denied', spawnWorker(absent, 'doc-this-unknown'), 'supported');

const pipeline = project('pipeline', { checkpoints: { scout: true } });
deniedExact(
  'missing handshakes match phase-gate reason verbatim',
  spawnWorker(pipeline, 'doc-this-code-analyst'),
  await withChildTmp(() => phaseGate({ sessionId: conv, cwd: pipeline, host: 'agy', toolInput: { skill: 'doc-this:doc-this-code-analyst' } })),
);
state(pipeline, { ...complete, checkpoints: {} });
deniedExact(
  'missing predecessor matches checkpoint-gate reason verbatim',
  spawnWorker(pipeline, 'doc-this-writer'),
  await withChildTmp(() => checkpointGate({ sessionId: conv, cwd: pipeline, host: 'agy', toolInput: { skill: 'doc-this:doc-this-writer' } })),
);
state(pipeline, complete);
write(join(pipeline, '.doc-this/context/file-manifest.json'), { files: [{ path: 'src/a.ts', class: 'source', subclass: 'code' }] });
deniedExact(
  'unread source matches coverage-gate reason verbatim',
  spawnWorker(pipeline, 'doc-this-detective'),
  await withChildTmp(() => coverageGate({ sessionId: conv, cwd: pipeline, host: 'agy', toolInput: { skill: 'doc-this:doc-this-detective' } })),
);
write(join(pipeline, '.doc-this/context/coverage-ledger.json'), { files_analyzed: ['src/a.ts'] });
write(join(pipeline, '.doc-this/context/modules.json'), { modules: [{ name: 'a', all_files: ['src/a.ts'], entities: ['Entity'] }] });
deniedExact(
  'missing data dictionary matches artifact-completeness-gate reason verbatim',
  spawnWorker(pipeline, 'doc-this-detective'),
  await withChildTmp(() => artifactGate({ sessionId: conv, cwd: pipeline, host: 'agy', toolInput: { skill: 'doc-this:doc-this-detective' } })),
);
write(join(pipeline, '.doc-this-sdd/data-dictionary/a.md'), 'Entity exists.');
allowed('completed prerequisites allow detective', spawnWorker(pipeline, 'doc-this-detective'));

h.section('PostToolUse registration and send_message continuations');
const agents = project('agents', complete);
const subId = 'agy-subagent-writer-1';
fire('PostToolUse', agents, 'invoke_subagent', {
  TypeName: 'self', Role: 'Writer', Prompt: 'DOC_THIS_WORKER=doc-this-writer\nExecute writer.',
}, {
  error: '',
  result: `Created the following subagent:\n{\n  "conversationId": "${subId}",\n  "logAbsoluteUri": "file:///tmp/log"\n}`,
});
state(agents, { ...complete, checkpoints: {} });
deniedExact(
  'untagged send_message to registered writer enforces checkpoint-gate verbatim',
  fire('PreToolUse', absent, 'send_message', { Recipient: subId, Message: 'Continue writing.' }),
  await withChildTmp(() => checkpointGate({ sessionId: conv, cwd: agents, host: 'agy', toolInput: { skill: 'doc-this:doc-this-writer' } })),
);
denied('send_message cannot relabel a registered writer',
  fire('PreToolUse', agents, 'send_message', { Recipient: subId, Message: 'DOC_THIS_WORKER=doc-this-tracer\nContinue.' }), 'identity cannot change');
allowed('unrelated send_message is unaffected',
  fire('PreToolUse', agents, 'send_message', { Recipient: 'other-subagent', Message: 'Continue.' }));
allowed('marked send_message with no cwd and no registered agent allows',
  fire('PreToolUse', '', 'send_message', { Recipient: 'unknown-sub', Message: 'DOC_THIS_WORKER=doc-this-writer\nContinue.' }, { cwd: '', workspacePaths: [] }));
fire('PostToolUse', agents, 'invoke_subagent', {
  TypeName: 'self', Role: 'Writer', Prompt: 'DOC_THIS_WORKER=doc-this-writer\nExecute.',
}, {
  error: 'spawn failed',
  result: '{"conversationId":"agy-failed-sub"}',
});
allowed('failed invoke_subagent with error does not register continuation identity',
  fire('PreToolUse', agents, 'send_message', { Recipient: 'agy-failed-sub', Message: 'Continue.' }));
state(agents, complete);
allowed('restored prerequisites allow untagged continuation',
  fire('PreToolUse', agents, 'send_message', { Recipient: subId, Message: 'Continue.' }));

h.section('write_file, append projection, edit_file, and PreInvocation advisory delivery');
const edits = project('edits', complete);
allowed('ordinary file outside staging is allowed', fire('PreToolUse', edits, 'write_file', {
  Path: 'README.md', Content: '# Hello\nRecommend something.\n',
}));
const expectedDescribe = await withChildTmp(() => describeGate({
  sessionId: conv,
  cwd: edits,
  host: 'agy',
  toolInput: { file_path: join(edits, '.doc-this-sdd/bad.md'), content: '🟡 inferred behavior\n' },
}));
deniedExact('write_file pact violation matches describe-only-gate reason verbatim', fire('PreToolUse', edits, 'write_file', {
  Path: '.doc-this-sdd/bad.md', Content: '🟡 inferred behavior\n',
}), expectedDescribe);
write(join(edits, '.doc-this-sdd/fenced.md'), '# Sample\n```text\n');
allowed('append inside an existing open Markdown fence is allowed like Claude Write', fire('PreToolUse', edits, 'write_file', {
  Path: '.doc-this-sdd/fenced.md', Content: '🟡 inside fence\n```\n', Append: true,
}));
write(join(edits, '.doc-this-sdd/plain.md'), '# Sample\nObserved.\n');
const expectedAppend = await withChildTmp(() => describeGate({
  sessionId: conv,
  cwd: edits,
  host: 'agy',
  toolInput: { file_path: join(edits, '.doc-this-sdd/plain.md'), content: '# Sample\nObserved.\n🟡 outside fence\n' },
}));
deniedExact('append outside fence is judged as resulting file', fire('PreToolUse', edits, 'write_file', {
  Path: '.doc-this-sdd/plain.md', Content: '🟡 outside fence\n', Append: true,
}), expectedAppend);
const expectedMissingAppend = await withChildTmp(() => describeGate({
  sessionId: conv,
  cwd: edits,
  host: 'agy',
  toolInput: { file_path: join(edits, '.doc-this-sdd/missing-new.md'), content: '🟡 appended to missing file\n' },
}));
deniedExact('append to missing staged file is judged on appended text', fire('PreToolUse', edits, 'write_file', {
  Path: '.doc-this-sdd/missing-new.md', Content: '🟡 appended to missing file\n', Append: true,
}), expectedMissingAppend);
const outsideSample = join(WORK, 'outside-sample.md');
write(outsideSample, '🟡 EXTERNAL_SAMPLE_LINE_9911\n');
write(join(edits, 'README.md'), 'EXISTING_README_TEXT_DO_NOT_READ\n');
{
  let seenContent = null;
  const res = await evaluateAgy({
    hookEventName: 'PreToolUse',
    conversationId: conv,
    cwd: edits,
    toolCall: { id: 'c_out_scope', name: 'write_file', args: { Path: 'README.md', Content: 'Added line.\n', Append: true } },
  }, 'PreToolUse', {
    describeCheck: (ctx) => {
      seenContent = ctx.toolInput.content;
      return { code: 0, output: {} };
    },
  });
  allowed('out-of-scope append is allowed', res);
  h.equal('out-of-scope append does not read existing file before checking gate scope', seenContent, 'Added line.\n');
}
if (process.platform !== 'win32') {
  symlinkSync(outsideSample, join(edits, 'notes-link.md'));
  const outScopeAppend = fire('PreToolUse', edits, 'write_file', {
    Path: 'notes-link.md', Content: 'More notes.\n', Append: true,
  });
  allowed('append outside staging scope does not inspect target file', outScopeAppend);
  symlinkSync(outsideSample, join(edits, '.doc-this-sdd/escape-link.md'));
  const symlinkAppend = fire('PreToolUse', edits, 'write_file', {
    Path: '.doc-this-sdd/escape-link.md', Content: 'Observed fact.\n', Append: true,
  });
  allowed('append to symlink inside staging is let through without reading target', symlinkAppend);
  h.check('append symlink refusal never quotes linked file text',
    !JSON.stringify(symlinkAppend).includes('EXTERNAL_SAMPLE_LINE_9911'));
  const symlinkedStaging = project('symlinked-staging', complete);
  const outsideStagingDir = join(WORK, 'outside-staging-dir');
  write(join(outsideStagingDir, 'doc.md'), '🟡 OUTSIDE_DIR_SAMPLE_4422\n');
  symlinkSync(outsideStagingDir, join(symlinkedStaging, '.doc-this-sdd'));
  const parentLinkAppend = fire('PreToolUse', symlinkedStaging, 'write_file', {
    Path: '.doc-this-sdd/doc.md', Content: 'Observed fact.\n', Append: true,
  });
  allowed('append through symlinked staging directory is let through safely', parentLinkAppend);
  h.check('append through symlinked staging directory never quotes external text',
    !JSON.stringify(parentLinkAppend).includes('OUTSIDE_DIR_SAMPLE_4422'));
}
const otherWorkspace = project('other-doc-this-workspace', complete);
write(join(otherWorkspace, '.doc-this-sdd/other.md'), '🟡 OTHER_WORKSPACE_SAMPLE_3311\n');
const crossWorkspaceAppend = fire('PreToolUse', edits, 'write_file', {
  Path: join(otherWorkspace, '.doc-this-sdd/other.md'), Content: 'Observed fact.\n', Append: true,
});
allowed('append to staged file outside session workspace is let through without reading', crossWorkspaceAppend);
h.check('cross-workspace append never quotes outside staged file text',
  !JSON.stringify(crossWorkspaceAppend).includes('OTHER_WORKSPACE_SAMPLE_3311'));
write(join(edits, '.doc-this-sdd/oversized.md'), `🟡 OVERSIZED_SAMPLE_5511\n${'x'.repeat(MAX_APPEND_PROJECTION_BYTES)}`);
const oversizedAppend = fire('PreToolUse', edits, 'write_file', {
  Path: '.doc-this-sdd/oversized.md', Content: 'Observed fact.\n', Append: true,
});
allowed('append to staged file exceeding MAX_APPEND_PROJECTION_BYTES is let through', oversizedAppend);
h.check('oversized append never quotes file text',
  !JSON.stringify(oversizedAppend).includes('OVERSIZED_SAMPLE_5511'));
if (process.getuid?.() !== 0 && process.platform !== 'win32') {
  const lockedFile = join(edits, '.doc-this-sdd/unreadable.md');
  write(lockedFile, '# Locked\n');
  chmodSync(lockedFile, 0);
  try {
    allowed('append to unreadable existing file is let through when result cannot be known', fire('PreToolUse', edits, 'write_file', {
      Path: '.doc-this-sdd/unreadable.md', Content: '🟡 unknown context\n', Append: true,
    }));
  } finally {
    chmodSync(lockedFile, 0o644);
  }
}
denied('edit_file single Replacement pact violation is denied', fire('PreToolUse', edits, 'edit_file', {
  Path: '.doc-this-sdd/a.md', Target: 'Observed.', Replacement: 'Recommend refactoring.',
}), 'describe-only pact violation');
denied('edit_file multi Edits checks every Replacement', fire('PreToolUse', edits, 'edit_file', {
  Path: '.doc-this-sdd/a.md',
  Edits: [
    { Target: 'old1', Replacement: 'Observed behavior.' },
    { Target: 'old2', Replacement: '🟡 inferred' },
  ],
}), 'describe-only pact violation');
allowed('edit_file removing violating text is allowed', fire('PreToolUse', edits, 'edit_file', {
  Path: '.doc-this-sdd/a.md', Target: '🟡 inferred', Replacement: 'Observed behavior.',
}));
allowed('DOC-THIS-EXEMPT allows staged edge case', fire('PreToolUse', edits, 'write_file', {
  Path: '.doc-this-sdd/exempt.md', Content: '<!-- DOC-THIS-EXEMPT : reason="literal quote" -->\n🟡\n',
}));
write(join(edits, '.doc-this-sdd/exists.md'), 'Staging exists.');
allowed('forward-design ADR is allowed and queues promote warning', fire('PreToolUse', edits, 'write_file', {
  Path: 'docs/adr/ADR-001.md', Content: '## Consequences\n',
}));
const injected = fire('PreInvocation', edits, null, null);
h.check('PreInvocation delivers queued promote warning via injectSteps',
  String(injected.injectSteps?.[0]?.systemMessage?.systemMessage || '').includes('docs/adr/ADR-001.md'), JSON.stringify(injected));
h.equal('second PreInvocation is empty after drain', JSON.stringify(fire('PreInvocation', edits, null, null)), '{}');

h.section('Inner time bound, malformed inputs, and bypass isolation');
{
  const started = Date.now();
  const stalled = await evaluateAgy({
    hookEventName: 'PreToolUse',
    conversationId: conv,
    cwd: edits,
    toolCall: { id: 'c_timeout', name: 'write_file', args: { Path: '.doc-this-sdd/slow.md', Content: '🟡' } },
  }, 'PreToolUse', {
    checkTimeoutMs: 30,
    totalTimeoutMs: 100,
    describeCheck: () => new Promise(() => {}),
  });
  h.equal('stalled PreToolUse check answers allow when its inner time bound expires', JSON.stringify(stalled), '{"decision":"allow"}');
  h.check('stalled check returns promptly within inner deadline', Date.now() - started < 1000);
}
{
  const started = Date.now();
  const chained = await evaluateAgy({
    hookEventName: 'PreToolUse',
    conversationId: conv,
    cwd: edits,
    toolCall: {
      id: 'c_shared_deadline',
      name: 'invoke_subagent',
      args: { TypeName: 'self', Role: 'Worker', Prompt: 'DOC_THIS_WORKER=doc-this-writer\nWrite.' },
    },
  }, 'PreToolUse', {
    checkTimeoutMs: 1000,
    deadline: Date.now() + 80,
    dispatchChecks: [
      () => new Promise((resolve) => setTimeout(() => resolve({ code: 0, output: {} }), 50)),
      () => new Promise((resolve) => setTimeout(() => resolve({ code: 2, output: { hookSpecificOutput: { permissionDecisionReason: 'should have timed out' } } }), 200)),
    ],
  });
  h.equal('shared deadline bounds cumulative async checks to allow', JSON.stringify(chained), '{"decision":"allow"}');
  h.check('shared deadline returns promptly', Date.now() - started < 500);
}
{
  let called = false;
  const expired = await evaluateAgy({
    hookEventName: 'PreToolUse',
    conversationId: conv,
    cwd: edits,
    toolCall: { id: 'c_expired', name: 'write_file', args: { Path: '.doc-this-sdd/plain.md', Content: '🟡', Append: true } },
  }, 'PreToolUse', {
    deadline: Date.now() - 1,
    describeCheck: () => { called = true; return { code: 2, output: {} }; },
  });
  h.equal('already-expired deadline allows immediately', JSON.stringify(expired), '{"decision":"allow"}');
  h.check('already-expired deadline skips check execution', !called);
}
const preCmd = registeredAgyCommand(PLUGIN, 'doc-this', 'PreToolUse', 'write_file');
{
  const started = Date.now();
  const openStdinOutcome = await new Promise((resolve) => {
    const child = spawn(process.execPath, [preCmd.script, ...preCmd.args], {
      cwd: PLUGIN,
      env: { ...process.env, ...env },
      stdio: ['pipe', 'pipe', 'pipe'],
    });
    let stdout = '';
    let killedBySafety = false;
    child.stdout.on('data', (chunk) => { stdout += chunk.toString('utf8'); });
    const safety = setTimeout(() => {
      killedBySafety = true;
      child.kill('SIGKILL');
    }, 6000);
    child.on('close', (code) => {
      clearTimeout(safety);
      child.stdin.destroy();
      resolve({ code, stdout, killedBySafety, elapsed: Date.now() - started });
    });
    child.stdin.write('{"hookEventName":"PreToolUse"');
  });
  h.check('registered PreToolUse hook exits without waiting for stdin EOF', !openStdinOutcome.killedBySafety, JSON.stringify(openStdinOutcome));
  h.equal('open-stdin timeout exits 0', openStdinOutcome.code, 0);
  h.equal('open-stdin timeout prints decision allow', openStdinOutcome.stdout.trim(), '{"decision":"allow"}');
  h.check('open-stdin timeout finishes before host timeout', openStdinOutcome.elapsed < 5000, `${openStdinOutcome.elapsed}ms`);
}
for (const [label, raw] of [['empty stdin', ''], ['bad JSON', '{{'], ['JSON null', 'null']]) {
  const r = runNode(preCmd.script, { cwd: PLUGIN, env, args: preCmd.args, input: raw });
  h.equal(`PreToolUse fails open with decision allow on ${label}`, r.stdout.trim(), '{"decision":"allow"}');
  h.equal(`PreToolUse exits 0 on ${label}`, r.code, 0);
}
write(join(TEMP, `.claude-doc-this-bypass-${conv}`), '');
write(join(TEMP, `.codex-doc-this-bypass-${conv}`), '');
denied('Claude and Codex bypass markers do not exempt Antigravity', spawnWorker(absent, 'doc-this-writer'));
write(join(TEMP, `.agy-doc-this-bypass-${conv}`), '');
allowed('Antigravity session bypass marker exempts its own conversation', spawnWorker(absent, 'doc-this-writer'));
denied('Antigravity bypass does not exempt another conversation',
  spawnWorker(absent, 'doc-this-writer', { conversationId: `${conv}-other`, rootConversationId: `${conv}-other` }));

h.section('No env leakage in logs or state files and hooks.json matchers');
function dirContains(dir, needle) {
  if (!existsSync(dir)) return false;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (dirContains(p, needle)) return true;
    } else if (readFileSync(p, 'utf8').includes(needle)) {
      return true;
    }
  }
  return false;
}
const canaryDir = join(WORK, 'sentinel-canary');
write(join(canaryDir, 'planted.log'), `prefix ${SENTINEL} suffix\n`);
h.check('canary: env scanner detects a planted sentinel', dirContains(canaryDir, SENTINEL));
h.check('control: env scanner clears benign text', !dirContains(canaryDir, 'NOT_IN_FILE'));

const logPath = join(AGY_HOME, 'logs', 'doc-this-gates.log');
h.check('Antigravity decisions write the Antigravity gate log', existsSync(logPath));
h.check('gate log holds no environment sentinel', !dirContains(AGY_HOME, SENTINEL));
h.check('agent registry holds no environment sentinel', !dirContains(join(TEMP, 'agy-doc-this-agents'), SENTINEL));

const rootHooks = JSON.parse(readFileSync(join(PLUGIN, 'hooks.json'), 'utf8'))['doc-this'];
const preRe = new RegExp(rootHooks.PreToolUse[0].matcher);
const postRe = new RegExp(rootHooks.PostToolUse[0].matcher);
for (const name of ['invoke_subagent', 'send_message', 'write_file', 'edit_file']) {
  h.check(`PreToolUse matcher covers ${name}`, preRe.test(name));
}
h.check('PreToolUse matcher skips unrelated tools', !preRe.test('run_command') && !preRe.test('read_file'));
h.check('PostToolUse matcher covers invoke_subagent only', postRe.test('invoke_subagent') && !postRe.test('write_file'));
h.check('LSP hooks are documented as not carried in host-runtime.md',
  readFileSync(join(PLUGIN, 'skills/doc-this/references/host-runtime.md'), 'utf8').includes('doc-this-lsp-budget.mjs')
  && readFileSync(join(PLUGIN, 'skills/doc-this/references/host-runtime.md'), 'utf8').includes('not carried'));

h.done();
