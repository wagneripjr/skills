import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const APPEND_SCRIPT = fileURLToPath(new URL('../append.mjs', import.meta.url));

export function pluginVersion() {
  return JSON.parse(readFileSync(new URL('../../../../.claude-plugin/plugin.json', import.meta.url), 'utf8')).version;
}
