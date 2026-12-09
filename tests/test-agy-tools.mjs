#!/usr/bin/env node
import { readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  AGY_SKILL_BODY_CAP_BYTES,
  agyEditsOf,
  agySpawnedIdsOf,
  agySubagentCallsOf,
  drainAgyAdvisories,
  enqueueAgyAdvisories,
  injectStepsOf,
  oversizedSkillsOf,
  sessionCwdOf,
  skillBodyBytes,
} from '../scripts/lib/agy-tools.mjs';
import { Harness } from './lib/harness.mjs';

const h = new Harness('Antigravity native tool transport');
const root = fileURLToPath(new URL('..', import.meta.url));
const cwd = h.mkTemp('agy-tools-');

h.section('Session cwd and skill body measurement');
h.equal('sessionCwdOf prefers payload cwd', sessionCwdOf({ cwd, workspacePaths: ['/other'] }), cwd);
h.equal('sessionCwdOf falls back to first workspacePath', sessionCwdOf({ workspacePaths: [cwd] }), cwd);
h.equal('sessionCwdOf returns empty string instead of plugin process.cwd when absent', sessionCwdOf({}), '');
h.equal('skillBodyBytes strips YAML frontmatter', skillBodyBytes('---\nname: x\n---\n\nhello\n'), 5);
const okfOversized = oversizedSkillsOf(join(root, 'plugins/okf-maintain'));
h.equal('oversizedSkillsOf identifies okf-maintain above 24000 bytes', okfOversized.length, 1);
h.check('oversized entry reports real body length above cap', okfOversized[0]?.name === 'okf-maintain' && okfOversized[0].bytes > AGY_SKILL_BODY_CAP_BYTES);
h.equal('oversizedSkillsOf reports zero oversized skills for postmortem', oversizedSkillsOf(join(root, 'plugins/postmortem')).length, 0);

h.section('File write and edit normalization');
const written = agyEditsOf({
  cwd,
  toolCall: { name: 'write_file', args: { Path: 'notes/a.md', Content: '# A\n' } },
});
h.equal('write_file resolves relative Path against session cwd', written[0]?.file_path, resolve(cwd, 'notes/a.md'));
h.equal('write_file preserves Content', written[0]?.content, '# A\n');
h.equal('relative Path with no session cwd is ignored instead of resolving against plugin root',
  agyEditsOf({ toolCall: { name: 'write_file', args: { Path: 'notes/a.md', Content: '# A\n' } } }).length, 0);
const singleEdit = agyEditsOf({
  cwd,
  toolCall: { name: 'edit_file', args: { Path: join(cwd, 'b.md'), Target: 'old', Replacement: 'new' } },
});
h.equal('single edit_file preserves Replacement as new_string', singleEdit[0]?.new_string, 'new');
const multiEdit = agyEditsOf({
  cwd,
  toolCall: {
    name: 'edit_file',
    args: {
      Path: 'c.md',
      Edits: [{ Target: 'a', Replacement: 'first' }, { Target: 'b', Replacement: 'second' }],
    },
  },
});
h.equal('multi edit_file emits one normalized edit per entry', multiEdit.length, 2);
h.equal('multi edit_file preserves every Replacement', multiEdit.map((e) => e.new_string).join(','), 'first,second');
h.equal('unrelated tools produce no file edits',
  agyEditsOf({ cwd, toolCall: { name: 'run_command', args: { CommandLine: 'ls' } } }).length, 0);

h.section('Subagent calls and spawned ids');
const flat = agySubagentCallsOf({
  toolCall: { name: 'invoke_subagent', args: { TypeName: 'self', Role: 'Doc-This Writer', Prompt: 'DOC_THIS_WORKER=doc-this-writer\nGo.' } },
});
h.equal('flat invoke_subagent preserves Prompt and Role', `${flat.length}:${flat[0]?.role}`, '1:Doc-This Writer');
const batched = agySubagentCallsOf({
  toolCall: { name: 'invoke_subagent', args: { Subagents: [{ TypeName: 'self', Role: 'A', Prompt: 'p1' }, { TypeName: 'self', Role: 'B', Prompt: 'p2' }] } },
});
h.equal('batched invoke_subagent preserves all entries', batched.map((c) => c.prompt).join(','), 'p1,p2');
const msg = agySubagentCallsOf({
  toolCall: { name: 'send_message', args: { Recipient: 'agy-sub-1', Message: 'Continue.' } },
});
h.equal('send_message preserves Recipient and Message', `${msg[0]?.recipient}:${msg[0]?.message}`, 'agy-sub-1:Continue.');
h.equal(
  'agySpawnedIdsOf parses Antigravity Created the following subagent output',
  agySpawnedIdsOf('Created the following subagent:\n{\n  "conversationId": "agy-sub-fixture-1",\n  "logAbsoluteUri": "file:///tmp/log"\n}').join(','),
  'agy-sub-fixture-1',
);
h.equal('agySpawnedIdsOf returns empty array when result has no conversationId', agySpawnedIdsOf('Error: failed').length, 0);

h.section('Advisory queue and injectSteps');
h.equal('empty injectSteps returns empty object', JSON.stringify(injectStepsOf([])), '{}');
const injected = injectStepsOf(['one', '', 'two']);
h.equal('injectSteps joins non-empty notices into a single systemMessage step',
  injected.injectSteps?.[0]?.systemMessage?.systemMessage, 'one\n\ntwo');
const conv = `agy-tools-conv-${process.pid}`;
enqueueAgyAdvisories('agy-tools-test', conv, ['first note', 'second note']);
h.equal('drain returns queued advisories', drainAgyAdvisories('agy-tools-test', conv).join('|'), 'first note|second note');
h.equal('second drain is empty', drainAgyAdvisories('agy-tools-test', conv).length, 0);

h.section('Canonical transport copy consistency');
const canonical = readFileSync(join(root, 'scripts/lib/agy-tools.mjs'), 'utf8');
for (const plugin of ['doc-this', 'okf-maintain']) {
  h.equal(`${plugin} ships the canonical Antigravity transport independently`,
    readFileSync(join(root, 'plugins', plugin, 'hooks/lib/agy-tools.mjs'), 'utf8'), canonical);
}
const canonicalEnvelope = readFileSync(join(root, 'scripts/lib/agy-envelope.mjs'), 'utf8');
for (const target of [
  'plugins/doc-this/hooks/lib/agy-envelope.mjs',
  'plugins/okf-maintain/hooks/lib/agy-envelope.mjs',
  'plugins/learning-capture/skills/learning-capture/scripts/adapters/agy-envelope.mjs',
]) {
  h.equal(`${target} matches canonical agy-envelope.mjs`, readFileSync(join(root, target), 'utf8'), canonicalEnvelope);
}

h.done();
