#!/usr/bin/env node
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(dirname(fileURLToPath(import.meta.url)));
if (process.argv.includes('--version')) {
  const manifest = JSON.parse(readFileSync(join(root, '.claude-plugin/marketplace.json'), 'utf8'));
  process.stdout.write(`${manifest.metadata.version}\n`);
  process.exit(0);
}
const check = process.argv.includes('--check');
const adapters = [
  ['scripts/lib/codex-tools.mjs', [
    'plugins/doc-this/hooks/lib/codex-tools.mjs',
    'plugins/okf-maintain/hooks/lib/codex-tools.mjs',
  ]],
  ['scripts/lib/agy-envelope.mjs', [
    'plugins/doc-this/hooks/lib/agy-envelope.mjs',
    'plugins/okf-maintain/hooks/lib/agy-envelope.mjs',
    'plugins/learning-capture/skills/learning-capture/scripts/adapters/agy-envelope.mjs',
  ]],
  ['scripts/lib/agy-tools.mjs', [
    'plugins/doc-this/hooks/lib/agy-tools.mjs',
    'plugins/okf-maintain/hooks/lib/agy-tools.mjs',
  ]],
];
for (const [sourceRel, targets] of adapters) {
  const source = readFileSync(join(root, sourceRel), 'utf8');
  for (const targetRel of targets) {
    const target = join(root, targetRel);
    let actual;
    try { actual = readFileSync(target, 'utf8'); } catch {}
    if (actual === source) continue;
    if (check) {
      process.stderr.write(`Host adapter copy differs: ${target}\n`);
      process.exitCode = 1;
    } else {
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, source);
    }
  }
}
