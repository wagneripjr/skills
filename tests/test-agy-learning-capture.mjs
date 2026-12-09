#!/usr/bin/env node
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Harness, runNode } from './lib/harness.mjs';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const PLUGIN = join(ROOT, 'plugins/learning-capture');
const HOOK = join(PLUGIN, 'hooks/agy-hook.mjs');
const APPEND = join(PLUGIN, 'skills/learning-capture/scripts/append.mjs');
const BOOTSTRAP = join(PLUGIN, 'skills/learning-capture/scripts/bootstrap.mjs');
const h = new Harness('Antigravity learning-capture native hook contracts');
const WORK = h.mkTemp('agy-learning-capture-');
const STATE = join(WORK, 'state');
const SENTINEL = 'AGY_LEARN_SECRET_SENTINEL_5512';
const { CLAUDE_PROJECT_DIR: _drop, LEARNING_CAPTURE_WORKER: _w, ...BASE_ENV } = process.env;
const env = { ...BASE_ENV, XDG_STATE_HOME: STATE, AGY_TEST_SECRET: SENTINEL };

const optedIn = join(WORK, 'opted-in');
const optedOut = join(WORK, 'opted-out');
mkdirSync(join(optedIn, '.learnings'), { recursive: true });
mkdirSync(optedOut, { recursive: true });

// Run from PLUGIN directory to match Antigravity's real hook cwd!
function fire(event, payload) {
  const r = runNode(HOOK, {
    cwd: PLUGIN,
    env,
    args: [event],
    input: typeof payload === 'string' ? payload : JSON.stringify(payload),
  });
  h.equal(`${event} exits 0`, r.code, 0);
  h.check(`${event} leaks no env sentinel`, !r.stdout.includes(SENTINEL) && !r.stderr.includes(SENTINEL));
  return JSON.parse(r.stdout);
}

const conv = `agy-learn-conv-${process.pid}`;

h.section('PostToolUse command result parsing and PreInvocation nudge delivery');
{
  const post = fire('PostToolUse', {
    hookEventName: 'PostToolUse',
    conversationId: conv,
    rootConversationId: conv,
    cwd: optedIn,
    error: '',
    toolCall: { id: 'c1', name: 'run_command', args: { CommandLine: 'npm test' } },
    result: 'Command exited with code 2.\n\nCommand output:\nnpm ERR! fail\n',
  });
  h.equal('PostToolUse emits empty object', JSON.stringify(post), '{}');
  const pre = fire('PreInvocation', { hookEventName: 'PreInvocation', conversationId: conv, cwd: optedIn });
  const text = pre.injectSteps?.[0]?.systemMessage?.systemMessage || '';
  h.check('PreInvocation delivers <error-detected> nudge', text.includes('<error-detected>') && text.includes('while running: npm test'), text);
  h.check('nudge asks for attribution fields', ['**Skill**', '**Fix-type**', '**Review**'].every((f) => text.includes(f)));
  h.equal('second PreInvocation is silent after drain', JSON.stringify(fire('PreInvocation', { hookEventName: 'PreInvocation', conversationId: conv, cwd: optedIn })), '{}');
}

h.section('Exit-code 0, subagents, opted-out projects, and unobserved outcomes stay silent');
const silentCases = [
  ['exit code 0 with error vocabulary', {
    cwd: optedIn,
    error: '',
    result: 'Command exited with code 0.\n\nCommand output:\ndocs/notes.md: npm ERR! example\n',
  }],
  ['background command still running (unobserved)', {
    cwd: optedIn,
    error: '',
    result: 'Tool is running as a background task with task id: t-1\nLog output:\nnpm ERR! fail',
  }],
  ['missing result and empty error (unobserved)', {
    cwd: optedIn,
    error: '',
  }],
  ['conflicting exit code 0 with non-empty tool error (unobserved)', {
    cwd: optedIn,
    error: 'transport warning',
    result: 'Command exited with code 0.\n\nCommand output:\nnpm ERR! fail\n',
  }],
  ['inside subagent (rootConversationId differs)', {
    cwd: optedIn,
    rootConversationId: `${conv}-parent`,
    error: '',
    result: 'Command exited with code 1.\n\nCommand output:\nnpm ERR! fail\n',
  }],
  ['opted-out project without .learnings/', {
    cwd: optedOut,
    error: '',
    result: 'Command exited with code 1.\n\nCommand output:\nnpm ERR! fail\n',
  }],
  ['missing cwd and workspacePaths does not probe plugin root', {
    cwd: '',
    workspacePaths: [],
    error: '',
    result: 'Command exited with code 1.\n\nCommand output:\nnpm ERR! fail\n',
  }],
];
for (const [label, fields] of silentCases) {
  const id = `${conv}-${label.replace(/[^a-z0-9]/gi, '_')}`;
  fire('PostToolUse', {
    hookEventName: 'PostToolUse',
    conversationId: id,
    rootConversationId: id,
    toolCall: { id: 'c', name: 'run_command', args: { CommandLine: 'npm test' } },
    ...fields,
  });
  const pre = fire('PreInvocation', { hookEventName: 'PreInvocation', conversationId: id, cwd: optedIn });
  h.equal(`silent: ${label}`, JSON.stringify(pre), '{}');
}

h.section('Truncated output reads full output only inside artifactDirectoryPath');
{
  const artifacts = join(WORK, 'artifacts');
  const outside = join(WORK, 'outside');
  mkdirSync(artifacts, { recursive: true });
  mkdirSync(outside, { recursive: true });
  const insideFile = join(artifacts, 'full.txt');
  const outsideFile = join(outside, 'secret.txt');
  writeFileSync(insideFile, 'Command exited with code 1.\n\nCommand output:\nnpm ERR! hidden in middle\n');
  writeFileSync(outsideFile, 'Command exited with code 1.\n\nCommand output:\nnpm ERR! outside artifact dir\n');

  const idIn = `${conv}-trunc-in`;
  fire('PostToolUse', {
    hookEventName: 'PostToolUse',
    conversationId: idIn,
    rootConversationId: idIn,
    cwd: optedIn,
    artifactDirectoryPath: artifacts,
    error: '',
    toolCall: { id: 'c', name: 'run_command', args: { CommandLine: 'npm test' } },
    result: `The tool's output was truncated due to being too long. You can find the full output in a file at file://${insideFile}.\n\nHere is a preview with the middle of the output truncated:\nCommand exited with code 1.\n\nCommand output:\nok start\n`,
  });
  const preIn = fire('PreInvocation', { hookEventName: 'PreInvocation', conversationId: idIn, cwd: optedIn });
  h.check('reads persisted output inside artifactDirectoryPath and nudges',
    String(preIn.injectSteps?.[0]?.systemMessage?.systemMessage || '').includes('<error-detected>'));

  const idOut = `${conv}-trunc-out`;
  fire('PostToolUse', {
    hookEventName: 'PostToolUse',
    conversationId: idOut,
    rootConversationId: idOut,
    cwd: optedIn,
    artifactDirectoryPath: artifacts,
    error: '',
    toolCall: { id: 'c', name: 'run_command', args: { CommandLine: 'npm test' } },
    result: `The tool's output was truncated due to being too long. You can find the full output in a file at file://${outsideFile}.\n\nHere is a preview with the middle of the output truncated:\nCommand exited with code 1.\n\nCommand output:\nok start\n`,
  });
  const preOut = fire('PreInvocation', { hookEventName: 'PreInvocation', conversationId: idOut, cwd: optedIn });
  h.equal('refuses to read persisted file outside artifactDirectoryPath', JSON.stringify(preOut), '{}');
}

h.section('SessionStart failure notice');
{
  const stuck = join(WORK, 'stuck-project');
  mkdirSync(join(stuck, '.git'), { recursive: true });
  runNode(BOOTSTRAP, { args: [stuck], cwd: stuck, env });
  const lock = join(stuck, '.learnings', '.append.lock');
  writeFileSync(lock, '');
  runNode(APPEND, {
    args: [stuck],
    cwd: stuck,
    env,
    input: '## [LRN] insight\n\n**Priority**: low\n**Status**: pending\n**Area**: tests\n\n### Summary\nkept for later\n',
  });
  const start = fire('SessionStart', { hookEventName: 'SessionStart', conversationId: conv, cwd: stuck });
  const notice = start.injectSteps?.[0]?.systemMessage?.systemMessage || '';
  h.check('SessionStart injects failure notice via injectSteps',
    notice.includes('--retry') && notice.includes('.append.lock'), notice);
  h.equal('SessionStart stays silent for an unrelated project',
    JSON.stringify(fire('SessionStart', { hookEventName: 'SessionStart', conversationId: conv, cwd: optedIn })), '{}');
}

h.section('Fail-open, registration, and env isolation');
for (const [label, raw] of [['empty', ''], ['bad JSON', '{{'], ['JSON null', 'null']]) {
  h.equal(`PostToolUse fails open on ${label}`, JSON.stringify(fire('PostToolUse', raw)), '{}');
  h.equal(`SessionStart fails open on ${label}`, JSON.stringify(fire('SessionStart', raw)), '{}');
}
const rootHooks = JSON.parse(readFileSync(join(PLUGIN, 'hooks.json'), 'utf8'))['learning-capture'];
h.check('hooks.json registers SessionStart, PreInvocation, PostToolUse/run_command and no Stop or PreToolUse',
  Array.isArray(rootHooks.SessionStart)
  && Array.isArray(rootHooks.PreInvocation)
  && rootHooks.PostToolUse?.[0]?.matcher === 'run_command'
  && !('Stop' in rootHooks)
  && !('PreToolUse' in rootHooks));
h.check('host-runtime.md states capture-on-stop.mjs is not carried under Antigravity',
  readFileSync(join(PLUGIN, 'skills/learning-capture/references/host-runtime.md'), 'utf8').includes('`capture-on-stop.mjs` is not carried'));

function scanDirForSentinel(dir) {
  if (!existsSync(dir)) return false;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, entry.name);
    if (entry.isDirectory()) {
      if (scanDirForSentinel(p)) return true;
    } else if (readFileSync(p, 'utf8').includes(SENTINEL)) {
      return true;
    }
  }
  return false;
}
h.check('no state file holds the environment sentinel', !scanDirForSentinel(STATE));

h.done();
