#!/usr/bin/env node
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Harness, runNode } from './lib/harness.mjs';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const PLUGIN = join(ROOT, 'plugins/doc-this');
const HOOKS = join(PLUGIN, 'hooks');
const ADAPTER = join(HOOKS, 'agy-hook-adapter.mjs');
const h = new Harness('Antigravity doc-this native hook contracts');
const WORK = h.mkTemp('agy-doc-this-');
const TEMP = join(WORK, 'tmp');
const AGY_HOME = join(WORK, 'agy-home');
mkdirSync(TEMP);
const SENTINEL = 'AGY_SECRET_ENV_SENTINEL_DO_NOT_LEAK_7741';
const env = { AGY_HOME, TMPDIR: TEMP, TEMP, TMP: TEMP, AGY_TEST_SECRET: SENTINEL };
const conv = `agy-doc-this-conv-${process.pid}`;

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

// Always run from PLUGIN directory to match Antigravity's real hook cwd!
const fire = (event, root, tool, args, extra = {}) => {
  const payload = {
    hookEventName: event,
    conversationId: conv,
    rootConversationId: conv,
    cwd: root,
    workspacePaths: root ? [root] : [],
    ...(tool ? { toolCall: { id: 'call_1', name: tool, args } } : {}),
    ...extra,
  };
  const result = runNode(ADAPTER, {
    cwd: PLUGIN,
    env,
    args: [event],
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
const allowed = (label, res) =>
  h.check(label, res.decision === 'allow', JSON.stringify(res));

h.section('Worker dispatch gates on invoke_subagent');
const absent = project('no-state');
for (const worker of ['scout', 'code-analyst', 'archaeologist', 'detective', 'architect', 'writer', 'reviewer']) {
  denied(`${worker} denied without anchor`, spawnWorker(absent, `doc-this-${worker}`), 'dispatch-gate');
}
allowed('optional tracer allowed without anchor', spawnWorker(absent, 'doc-this-tracer'));
allowed('ordinary unrelated subagent allowed', fire('PreToolUse', absent, 'invoke_subagent', {
  TypeName: 'research', Role: 'Code Explorer', Prompt: 'Inspect README.md.',
}));
denied('reserved worker Role without marker denied', fire('PreToolUse', absent, 'invoke_subagent', {
  TypeName: 'self', Role: 'doc-this-writer', Prompt: 'Write specs.',
}), 'first prompt line');
denied('unknown marked worker denied', spawnWorker(absent, 'doc-this-unknown'), 'supported');

const pipeline = project('pipeline', { checkpoints: { scout: true } });
denied('missing handshakes reach phase-gate', spawnWorker(pipeline, 'doc-this-code-analyst'), 'phase-gate');
state(pipeline, { ...complete, checkpoints: {} });
denied('missing predecessor reaches checkpoint-gate', spawnWorker(pipeline, 'doc-this-writer'), 'checkpoint-gate');
state(pipeline, complete);
write(join(pipeline, '.doc-this/context/file-manifest.json'), { files: [{ path: 'src/a.ts', class: 'source', subclass: 'code' }] });
denied('unread source reaches coverage-gate', spawnWorker(pipeline, 'doc-this-detective'), 'analysis coverage');
write(join(pipeline, '.doc-this/context/coverage-ledger.json'), { files_analyzed: ['src/a.ts'] });
write(join(pipeline, '.doc-this/context/modules.json'), { modules: [{ name: 'a', all_files: ['src/a.ts'], entities: ['Entity'] }] });
denied('missing data dictionary reaches artifact-completeness-gate', spawnWorker(pipeline, 'doc-this-detective'), 'artifact-completeness');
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
denied('untagged send_message to registered writer enforces gates from registered cwd',
  fire('PreToolUse', absent, 'send_message', { Recipient: subId, Message: 'Continue writing.' }), 'checkpoint-gate');
denied('send_message cannot relabel a registered writer',
  fire('PreToolUse', agents, 'send_message', { Recipient: subId, Message: 'DOC_THIS_WORKER=doc-this-tracer\nContinue.' }), 'identity cannot change');
allowed('unrelated send_message is unaffected',
  fire('PreToolUse', agents, 'send_message', { Recipient: 'other-subagent', Message: 'Continue.' }));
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

h.section('write_file and edit_file gates plus PreInvocation advisory delivery');
const edits = project('edits', complete);
allowed('ordinary file outside staging is allowed', fire('PreToolUse', edits, 'write_file', {
  Path: 'README.md', Content: '# Hello\nRecommend something.\n',
}));
denied('write_file pact violation in staging is denied with same reason', fire('PreToolUse', edits, 'write_file', {
  Path: '.doc-this-sdd/bad.md', Content: '🟡 inferred behavior\n',
}), 'describe-only pact violation');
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

h.section('Fail-open contract on malformed inputs and bypass isolation');
for (const [label, raw] of [['empty stdin', ''], ['bad JSON', '{{'], ['JSON null', 'null']]) {
  const r = runNode(ADAPTER, { cwd: PLUGIN, env, args: ['PreToolUse'], input: raw });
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
const logPath = join(AGY_HOME, 'logs', 'doc-this-gates.log');
h.check('Antigravity decisions write the Antigravity gate log', existsSync(logPath));
h.check('gate log holds no environment sentinel', !readFileSync(logPath, 'utf8').includes(SENTINEL));
const agentDir = join(TEMP, 'agy-doc-this-agents');
if (existsSync(agentDir)) {
  for (const f of readdirSync(agentDir)) {
    h.check(`agent registry ${f} holds no environment sentinel`, !readFileSync(join(agentDir, f), 'utf8').includes(SENTINEL));
  }
}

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
