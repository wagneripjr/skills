import { createHash } from 'node:crypto';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { isAbsolute, join, resolve } from 'node:path';

export const AGY_SKILL_BODY_CAP_BYTES = 24000;

export function sessionCwdOf(input) {
  if (typeof input?.cwd === 'string' && input.cwd !== '') return input.cwd;
  if (Array.isArray(input?.workspacePaths) && typeof input.workspacePaths[0] === 'string' && input.workspacePaths[0] !== '') {
    return input.workspacePaths[0];
  }
  return '';
}

export function skillBodyBytes(skillText) {
  if (typeof skillText !== 'string') return 0;
  const match = /^---\r?\n[\s\S]*?\r?\n---\r?\n?/.exec(skillText);
  const body = match ? skillText.slice(match[0].length) : skillText;
  return Buffer.byteLength(body.trim(), 'utf8');
}

export function oversizedSkillsOf(pluginRoot, cap = AGY_SKILL_BODY_CAP_BYTES) {
  const skillsDir = join(pluginRoot, 'skills');
  if (!existsSync(skillsDir)) return [];
  const oversized = [];
  for (const entry of readdirSync(skillsDir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    if (!entry.isDirectory()) continue;
    const skillPath = join(skillsDir, entry.name, 'SKILL.md');
    if (!existsSync(skillPath)) continue;
    let text;
    try { text = readFileSync(skillPath, 'utf8'); } catch { continue; }
    const bytes = skillBodyBytes(text);
    if (bytes > cap) oversized.push({ name: entry.name, bytes, cap, path: skillPath });
  }
  return oversized;
}

export function injectStepsOf(messages) {
  const clean = (Array.isArray(messages) ? messages : [])
    .filter((text) => typeof text === 'string' && text.trim() !== '');
  if (clean.length === 0) return {};
  return { injectSteps: [{ systemMessage: { systemMessage: clean.join('\n\n') } }] };
}

export function agyEditsOf(input) {
  const tool = typeof input?.toolCall?.name === 'string' ? input.toolCall.name : '';
  const args = input?.toolCall?.args && typeof input.toolCall.args === 'object' ? input.toolCall.args : {};
  if (tool !== 'write_file' && tool !== 'edit_file') return [];
  const rawPath = typeof args.Path === 'string' ? args.Path : '';
  if (!rawPath) return [];
  const cwd = sessionCwdOf(input);
  if (!isAbsolute(rawPath) && !cwd) return [];
  const filePath = isAbsolute(rawPath) ? resolve(rawPath) : resolve(cwd, rawPath);
  if (tool === 'write_file') {
    const content = typeof args.Content === 'string' ? args.Content : '';
    return [{ file_path: filePath, content, operation: args.Append === true ? 'append' : 'write' }];
  }
  if (Array.isArray(args.Edits) && args.Edits.length > 0) {
    return args.Edits.map((edit) => ({
      file_path: filePath,
      old_string: typeof edit?.Target === 'string' ? edit.Target : '',
      new_string: typeof edit?.Replacement === 'string' ? edit.Replacement : '',
      operation: 'edit',
    }));
  }
  return [{
    file_path: filePath,
    old_string: typeof args.Target === 'string' ? args.Target : '',
    new_string: typeof args.Replacement === 'string' ? args.Replacement : '',
    operation: 'edit',
  }];
}

export function agySubagentCallsOf(input) {
  const tool = typeof input?.toolCall?.name === 'string' ? input.toolCall.name : '';
  const args = input?.toolCall?.args && typeof input.toolCall.args === 'object' ? input.toolCall.args : {};
  if (tool === 'invoke_subagent') {
    if (Array.isArray(args.Subagents) && args.Subagents.length > 0) {
      return args.Subagents.map((item) => ({
        prompt: typeof item?.Prompt === 'string' ? item.Prompt : '',
        role: typeof item?.Role === 'string' ? item.Role : '',
        typeName: typeof item?.TypeName === 'string' ? item.TypeName : '',
      }));
    }
    return [{
      prompt: typeof args.Prompt === 'string' ? args.Prompt : '',
      role: typeof args.Role === 'string' ? args.Role : '',
      typeName: typeof args.TypeName === 'string' ? args.TypeName : '',
    }];
  }
  if (tool === 'send_message') {
    return [{
      recipient: typeof args.Recipient === 'string' ? args.Recipient : '',
      message: typeof args.Message === 'string' ? args.Message : '',
    }];
  }
  return [];
}

export function agySpawnedIdsOf(resultText) {
  if (typeof resultText !== 'string' || resultText.trim() === '') return [];
  const ids = new Set();
  const trimmed = resultText.trim();
  const collect = (value) => {
    if (!value || typeof value !== 'object') return;
    if (Array.isArray(value)) {
      for (const item of value) collect(item);
      return;
    }
    if (typeof value.conversationId === 'string' && value.conversationId) ids.add(value.conversationId);
    for (const child of Object.values(value)) {
      if (child && typeof child === 'object') collect(child);
    }
  };
  try {
    collect(JSON.parse(trimmed));
  } catch {
    const start = trimmed.indexOf('{');
    const end = trimmed.lastIndexOf('}');
    if (start >= 0 && end > start) {
      try { collect(JSON.parse(trimmed.slice(start, end + 1))); } catch {}
    }
  }
  if (ids.size === 0) {
    for (const match of resultText.matchAll(/"conversationId"\s*:\s*"([^"]+)"/g)) {
      if (match[1]) ids.add(match[1]);
    }
  }
  return [...ids];
}

function advisoryPath(namespace, conversationId) {
  if (!conversationId) return null;
  const hash = createHash('sha256').update(`${namespace}\0${conversationId}`).digest('hex');
  return join(tmpdir(), `${namespace}-advisories`, `${hash}.jsonl`);
}

export function enqueueAgyAdvisories(namespace, conversationId, messages) {
  const clean = (Array.isArray(messages) ? messages : [])
    .filter((text) => typeof text === 'string' && text.trim() !== '');
  const file = advisoryPath(namespace, conversationId);
  if (!file || clean.length === 0) return;
  try {
    mkdirSync(join(tmpdir(), `${namespace}-advisories`), { recursive: true, mode: 0o700 });
    appendFileSync(file, clean.map((text) => `${JSON.stringify(text)}\n`).join(''), { mode: 0o600 });
  } catch {}
}

export function drainAgyAdvisories(namespace, conversationId) {
  const file = advisoryPath(namespace, conversationId);
  if (!file || !existsSync(file)) return [];
  let raw = '';
  try { raw = readFileSync(file, 'utf8'); } catch { return []; }
  try { rmSync(file, { force: true }); } catch {}
  const out = [];
  for (const line of raw.split('\n')) {
    if (!line.trim()) continue;
    try {
      const value = JSON.parse(line);
      if (typeof value === 'string' && value.trim() !== '') out.push(value);
    } catch {}
  }
  return out;
}

export async function readStdinJson(stream = process.stdin) {
  try {
    const chunks = [];
    for await (const chunk of stream) {
      chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    }
    const parsed = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    if (parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed)) {
      return { ok: true, value: parsed };
    }
    return { ok: false, value: {} };
  } catch {
    return { ok: false, value: {} };
  }
}
