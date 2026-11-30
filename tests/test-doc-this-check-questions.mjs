#!/usr/bin/env node
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { Harness, runNode } from './lib/harness.mjs';

const ROOT = dirname(dirname(fileURLToPath(import.meta.url)));
const TARGET = join(ROOT, 'plugins/doc-this/skills/doc-this-reviewer/scripts/check-questions.mjs');
const VERSION = JSON.parse(readFileSync(join(ROOT, 'plugins/doc-this/.claude-plugin/plugin.json'), 'utf8')).version;

const h = new Harness('doc-this check-questions');

const MANIFEST = {
  files: [
    { path: 'src/billing/Invoice.cs', class: 'source', subclass: 'code' },
    { path: 'src/billing/Invoice.aspx', class: 'source', subclass: 'markup' },
    { path: 'lib/vendor/payments.min.js', class: 'vendored', subclass: '' },
  ],
};

const entry = (id, { searched = 'src/billing/ read in full', probes = 'runtime — production log of POST /invoices; person — billing operations', answer = '' } = {}) => {
  const lines = [`### 🔴 ${id} — What rounding does the tax service apply?`];
  if (searched !== null) lines.push(`- **Searched**: ${searched}`);
  if (probes !== null) lines.push(`- **Probes**: ${probes}`);
  if (answer !== null) lines.push(`- **Answer**: ${answer}`);
  return lines.join('\n');
};

function project(files, { manifest = true } = {}) {
  const root = h.mkTemp('dt-cq-');
  const out = join(root, '.doc-this-sdd');
  mkdirSync(out, { recursive: true });
  if (manifest) {
    mkdirSync(join(root, '.doc-this/context'), { recursive: true });
    writeFileSync(join(root, '.doc-this/context/file-manifest.json'), JSON.stringify(MANIFEST));
  }
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(dirname(join(out, rel)), { recursive: true });
    writeFileSync(join(out, rel), `# Questions\n\n${text}\n`);
  }
  return root;
}

const run = (root, args = ['.doc-this-sdd']) => runNode(TARGET, { args, cwd: root });

h.section('usage and version');
{
  const root = project({});
  h.equal('no output folder is a usage error', run(root, []).code, 2);
  h.equal('a missing output folder is a usage error', run(root, ['nope']).code, 2);
  h.equal('an explicit missing manifest is a usage error', run(root, ['.doc-this-sdd', '--manifest', 'missing.json']).code, 2);
  const v = run(root, ['--version']);
  h.check('--version prints the plugin version', v.code === 0 && v.stdout.trim() === `check-questions ${VERSION}`, v.stdout);
  const none = run(root);
  h.check('no questions.md is "nothing was checked", never a pass', none.code === 3 && none.stdout.includes('nothing was checked'), `${none.code} ${none.stdout}`);
}

h.section('well-formed entries pass, and the pass is visibly an evaluation');
{
  const root = project({
    'questions.md': entry('Q-TAX-001'),
    'billing/questions.md': `${entry('Q-BIL-001', { probes: 'documentation of the external tax API; `lib/vendor/payments.min.js` (vendored, outside the manifest source)' })}\n\n${entry('Q-BIL-002', { answer: 'Bankers rounding — confirmed by the finance team' })}`,
  });
  const r = run(root);
  h.equal('global and unit files with valid entries exit 0', r.code, 0);
  h.check('the summary counts every entry it read', r.stdout.includes('2 file(s), 3 entries, 0 finding(s)'), r.stdout);
  h.check('the summary says the probe check ran against the manifest', r.stdout.includes('manifest: 2 source paths'), r.stdout);
}
{
  const root = project({ 'questions.md': entry('Q-FAT-001', { searched: 'src/billing/ lido por completo', probes: 'pessoa — equipe financeira' }) });
  h.equal('values in another doc_language pass under the fixed labels', run(root).code, 0);
}
{
  const root = project({
    'questions.md': '### 🔴 Q-TAX-004 — Which tax table applies?\n- **Searched**: src/billing/ read in full\n- **Probes**:\n  - runtime — a request sample with the tax header\n  - person — billing operations\n- **Answer**:',
  });
  h.equal('probes written as indented sub-bullets count as text', run(root).code, 0);
}

h.section('missing or empty fields are named');
{
  const r = run(project({ 'questions.md': entry('Q-TAX-002', { probes: null }) }));
  h.check('a missing Probes fails and names the entry', r.code === 1 && /Q-TAX-002 missing \*\*Probes\*\*/.test(r.stdout), r.stdout);
}
{
  const r = run(project({ 'questions.md': entry('Q-TAX-003', { searched: ' — ' }) }));
  h.check('a Searched with no words fails', r.code === 1 && /Q-TAX-003 \*\*Searched\*\* is empty/.test(r.stdout), r.stdout);
}
{
  const r = run(project({ 'questions.md': entry('Q-TAX-005', { answer: null }) }));
  h.check('a missing Answer field fails, since file-mode answers have nowhere to go', r.code === 1 && /missing \*\*Answer\*\*/.test(r.stdout), r.stdout);
}

h.section('a probe that names a readable repository file is a self-inflicted gap');
{
  const r = run(project({ 'questions.md': entry('Q-BIL-003', { probes: 'read `src/billing/Invoice.cs:42` for the rounding call' }) }));
  h.check('a probe naming a manifest source file with a line fails', r.code === 1 && r.stdout.includes('(src/billing/Invoice.cs)') && r.stdout.includes('self-inflicted'), r.stdout);
}
{
  const r = run(project({ 'questions.md': entry('Q-BIL-004', { probes: 'everything under src/billing/' }) }));
  h.check('a probe naming a directory of manifest source fails', r.code === 1 && r.stdout.includes('(src/billing/)'), r.stdout);
}
{
  const r = run(project({ 'questions.md': '### 🔴 Q-BIL-005 — Who calls the page?\n- **Searched**: grep across sources\n- **Probes**:\n  - person — ops\n  - ./src/billing/Invoice.aspx\n- **Answer**:' }));
  h.check('a source file hidden in a probe sub-bullet still fails', r.code === 1 && r.stdout.includes('(src/billing/Invoice.aspx)'), r.stdout);
}
{
  const r = run(project({ 'questions.md': entry('Q-BIL-006', { probes: 'read `src/billing/Invoice.cs:42`' }) }, { manifest: false }));
  h.check('without a manifest the probe check is skipped out loud, not silently', r.code === 0 && r.stdout.includes('probe check skipped'), r.stdout);
}

h.section('gaps outside the entry shape are not silently skipped');
{
  const r = run(project({ 'questions.md': '- 🔴 Q-001 unknown owner' }));
  h.check('a bullet gap with an ID fails', r.code === 1 && r.stdout.includes('outside the entry shape'), r.stdout);
  h.check('and is not counted as an entry', r.stdout.includes('0 entries'), r.stdout);
}
{
  const r = run(project({ 'questions.md': '🔴 Who approves refunds?' }));
  h.equal('a gap with no ID fails', r.code, 1);
}
{
  const r = run(project({ 'questions.md': '| 🔴 | Who approves refunds? |' }));
  h.equal('a gap in a table row fails', r.code, 1);
}
{
  const r = run(project({ 'questions.md': '### 🔴 Q-TAX-006 What rounding?\n- **Searched**: x\n- **Probes**: y\n- **Answer**:' }));
  h.equal('a heading without the em dash separator fails', r.code, 1);
}
{
  const r = run(project({ 'questions.md': `${entry('Q-TAX-007')}\n\n${entry('Q-TAX-007')}` }));
  h.check('a repeated ID in one file fails', r.code === 1 && r.stdout.includes('ID already used'), r.stdout);
}
{
  const r = run(project({ 'questions.md': entry('Q-TAX-008'), '.analyst-staging/questions.md': '- 🔴 draft' }));
  h.equal('dot-directories under the output folder are not read', r.code, 0);
}

h.done();
