import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export function registeredAgyCommand(pluginDir, pluginName, event, toolName = null) {
  const manifest = JSON.parse(readFileSync(join(pluginDir, 'hooks.json'), 'utf8'));
  const group = manifest?.[pluginName];
  if (!group || typeof group !== 'object') throw new Error(`Missing hooks.json group for ${pluginName}`);
  const entries = group[event];
  if (!Array.isArray(entries) || entries.length === 0) throw new Error(`No ${event} hooks registered for ${pluginName}`);

  let handler;
  if (event === 'PreToolUse' || event === 'PostToolUse') {
    const matched = entries.find((entry) => {
      const pattern = typeof entry?.matcher === 'string' ? entry.matcher : '';
      if (pattern === '' || pattern === '*') return true;
      return new RegExp(pattern).test(String(toolName ?? ''));
    });
    if (!matched || !Array.isArray(matched.hooks) || matched.hooks.length === 0) {
      throw new Error(`No ${event} hook matching tool "${toolName}" for ${pluginName}`);
    }
    handler = matched.hooks[0];
  } else {
    handler = entries[0];
  }

  const command = String(handler?.command ?? '');
  const parsed = /^node (\.\/hooks\/[\w.-]+\.mjs)(?:\s+(.+))?$/.exec(command);
  if (!parsed) throw new Error(`Unexpected Antigravity hook command for ${pluginName}/${event}: ${command}`);
  return {
    script: join(pluginDir, parsed[1]),
    args: parsed[2] ? parsed[2].trim().split(/\s+/) : [],
    timeout: Number(handler?.timeout) > 0 ? Number(handler.timeout) : 30,
  };
}
