#!/usr/bin/env node
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import { Harness, runNode, skip } from './lib/harness.mjs';
import { registeredAgyCommand } from './lib/agy-hooks.mjs';
import { IGNORED_DOT_DIR, REQUIREMENT, linkedWorktree, profiledRepo, rootHeading } from './lib/okf-worktree.mjs';

if (spawnSync('git', ['--version']).status !== 0) skip('git is required');

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const PLUGIN = join(ROOT, 'plugins/okf-maintain');
const h = new Harness('Antigravity okf-maintain native hook contracts');
const WORK = h.mkTemp('agy-okf-');
const SENTINEL = 'AGY_OKF_SECRET_SENTINEL_9912';
const env = { AGY_TEST_SECRET: SENTINEL };

const write = (path, body) => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, body);
};

function repo(name) {
  const root = join(WORK, name);
  mkdirSync(root);
  const r = spawnSync('git', ['init', '-q', root]);
  if (r.status !== 0) throw new Error('git init failed');
  write(join(root, 'docs/okf.yaml'), 'okf_version: "0.2"\n');
  write(join(root, 'docs/alpha.md'), '# Alpha\n');
  return root;
}

function fire(event, payload, toolName = 'write_file') {
  const tool = typeof payload === 'object' && payload?.toolCall?.name ? payload.toolCall.name : toolName;
  const cmd = registeredAgyCommand(PLUGIN, 'okf-maintain', event, tool);
  const r = runNode(cmd.script, {
    cwd: PLUGIN,
    env,
    args: cmd.args,
    input: typeof payload === 'string' ? payload : JSON.stringify(payload),
  });
  h.equal(`${event} exits 0`, r.code, 0);
  h.check(`${event} leaks no env sentinel`, !r.stdout.includes(SENTINEL) && !r.stderr.includes(SENTINEL));
  return JSON.parse(r.stdout);
}

h.section('SessionStart announces the 24000-byte skill body cap');
const start = fire('SessionStart', { hookEventName: 'SessionStart', conversationId: 'agy-okf-1', cwd: WORK });
const msg = start.injectSteps?.[0]?.systemMessage?.systemMessage || '';
h.check('SessionStart names okf-maintain and the 24000-byte cap', msg.includes('okf-maintain') && msg.includes('24000'), msg);
h.check('SessionStart points to the installed SKILL.md path', msg.includes(join(PLUGIN, 'skills/okf-maintain/SKILL.md')), msg);

h.section('PostToolUse regenerates the edited repository');
const session = repo('session');
const target = repo('target');
const resWrite = fire('PostToolUse', {
  hookEventName: 'PostToolUse',
  conversationId: 'agy-okf-1',
  cwd: session,
  error: '',
  toolCall: { id: 'call_1', name: 'write_file', args: { Path: join(target, 'docs/alpha.md'), Content: '# Alpha\n' } },
});
h.equal('write_file PostToolUse returns empty object', JSON.stringify(resWrite), '{}');
h.check('edited repository docs/index.md and root index.md are regenerated',
  existsSync(join(target, 'docs/index.md')) && existsSync(join(target, 'index.md')));
h.check('unrelated session repository docs/index.md and root index.md are untouched',
  !existsSync(join(session, 'docs/index.md')) && !existsSync(join(session, 'index.md')));
h.check('generated index contains no env sentinel', !readFileSync(join(target, 'docs/index.md'), 'utf8').includes(SENTINEL));

write(join(target, 'docs/beta.md'), '# Beta\n');
fire('PostToolUse', {
  hookEventName: 'PostToolUse',
  conversationId: 'agy-okf-1',
  cwd: target,
  error: '',
  toolCall: { id: 'call_2', name: 'edit_file', args: { Path: 'docs/beta.md', Target: 'Beta', Replacement: 'Beta Updated' } },
});
h.check('edit_file with relative Path resolves against payload cwd and regenerates',
  readFileSync(join(target, 'docs/index.md'), 'utf8').includes('(beta.md)'));

h.section('PostToolUse in a linked worktree lists what the generator lists and titles by the main checkout');
const main = profiledRepo(join(WORK, 'acme'));
const tree = linkedWorktree(main, join(WORK, 'feature-x-branch'), 'feature-x');
write(join(tree, IGNORED_DOT_DIR, 'plan.md'), '# A plan\n');
fire('PostToolUse', {
  hookEventName: 'PostToolUse',
  conversationId: 'agy-okf-1',
  cwd: tree,
  error: '',
  toolCall: { id: 'call_wt_1', name: 'write_file', args: { Path: join(tree, IGNORED_DOT_DIR, 'plan.md'), Content: '# A plan\n' } },
});
h.check('write_file to a gitignored dot-directory in a worktree regenerates nothing',
  !existsSync(join(tree, 'index.md')) && !existsSync(join(tree, 'docs/index.md')));
fire('PostToolUse', {
  hookEventName: 'PostToolUse',
  conversationId: 'agy-okf-1',
  cwd: tree,
  error: '',
  toolCall: { id: 'call_wt_2', name: 'edit_file', args: { Path: REQUIREMENT, Target: 'body', Replacement: 'body' } },
});
h.equal('edit_file in a linked worktree titles the root index with the main checkout name', rootHeading(tree), '# acme');

h.section('Failed tool calls and malformed inputs do not regenerate and fail open');
const failedRepo = repo('failed');
fire('PostToolUse', {
  hookEventName: 'PostToolUse',
  conversationId: 'agy-okf-1',
  cwd: failedRepo,
  error: 'permission denied',
  toolCall: { id: 'call_3', name: 'write_file', args: { Path: 'docs/alpha.md', Content: '# Alpha\n' } },
});
h.check('PostToolUse with non-empty error skips regeneration',
  !existsSync(join(failedRepo, 'docs/index.md')) && !existsSync(join(failedRepo, 'index.md')));

for (const [label, raw] of [['empty stdin', ''], ['malformed JSON', 'not json'], ['JSON null', 'null']]) {
  const res = fire('PostToolUse', raw);
  h.equal(`PostToolUse fails open on ${label}`, JSON.stringify(res), '{}');
}

const hooksJson = JSON.parse(readFileSync(join(PLUGIN, 'hooks.json'), 'utf8'))['okf-maintain'];
const postRe = new RegExp(hooksJson.PostToolUse[0].matcher);
h.check('hooks.json matches write_file and edit_file only', postRe.test('write_file') && postRe.test('edit_file') && !postRe.test('run_command'));
h.check('hooks.json registers SessionStart and no PreToolUse', Array.isArray(hooksJson.SessionStart) && !('PreToolUse' in hooksJson));

h.done();
