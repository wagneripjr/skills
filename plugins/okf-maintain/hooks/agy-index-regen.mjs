#!/usr/bin/env node
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { regenerateFile } from './okf-index-regen.mjs';
import { agyEditsOf, injectStepsOf, oversizedSkillsOf, readStdinJson } from './lib/agy-tools.mjs';

const PLUGIN_ROOT = dirname(dirname(fileURLToPath(import.meta.url)));

export function evaluate(input, eventArg = '') {
  const safe = input && typeof input === 'object' && !Array.isArray(input) ? input : {};
  const event = eventArg || (typeof safe.hookEventName === 'string' ? safe.hookEventName : '');

  if (event === 'SessionStart') {
    const notices = oversizedSkillsOf(PLUGIN_ROOT).map(
      ({ name, bytes, cap, path }) =>
        `okf-maintain: skill "${name}" body is ${bytes} bytes, exceeding Antigravity's ${cap}-byte loader cap. ` +
        `Read the full SKILL.md from disk (${path}) with read_file rather than relying on a truncated slash load.`,
    );
    return injectStepsOf(notices);
  }

  if (event === 'PostToolUse') {
    if (typeof safe.error === 'string' && safe.error.trim() !== '') return {};
    const paths = new Set(agyEditsOf(safe).map((edit) => edit.file_path).filter(Boolean));
    for (const file of paths) {
      try { regenerateFile(file); } catch (error) {
        process.stderr.write(`okf-index-regen: ${error?.message ?? 'unknown error'}\n`);
      }
    }
    return {};
  }

  return {};
}

if (process.argv[1] && existsSync(process.argv[1]) && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href) {
  if (process.argv.includes('--version')) {
    const manifest = JSON.parse(readFileSync(join(PLUGIN_ROOT, '.antigravity-plugin/plugin.json'), 'utf8'));
    process.stdout.write(`${manifest.version}\n`);
    process.exit(0);
  }
  const eventArg = process.argv[2] ?? '';
  let output = {};
  try {
    const parsed = await readStdinJson();
    if (parsed.ok) output = evaluate(parsed.value, eventArg);
  } catch (error) {
    process.stderr.write(`okf-index-regen: ${error?.message ?? 'unknown error'}\n`);
    output = {};
  }
  process.stdout.write(`${JSON.stringify(output)}\n`);
}
