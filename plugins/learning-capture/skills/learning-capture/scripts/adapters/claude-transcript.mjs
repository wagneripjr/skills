import { closeSync, openSync, readSync, statSync } from 'node:fs';
import { transcript } from '../ports/transcript.mjs';

const REMINDER = /<system-reminder\b[^>]*>[\s\S]*?<\/system-reminder\b[^>]*>/g;

const plain = (content) => (typeof content === 'string' ? content : (Array.isArray(content) ? content : []).map((block) => block?.text ?? '').join('\n'));

function said(label, content) {
  const text = plain(content).replace(REMINDER, '').trim();
  return text ? [{ label, text, spoken: true }] : [];
}

function blockEvents(speaker, block) {
  if (block?.type === 'text') return said(speaker, block.text);
  if (block?.type === 'tool_use') return [{ label: `tool ${block.name}`, text: JSON.stringify(block.input ?? {}) }];
  if (block?.type === 'tool_result') return [{ label: block.is_error ? 'failed result' : 'result', text: plain(block.content) }];
  return [];
}

function eventsOf(line) {
  let record;
  try {
    record = JSON.parse(line);
  } catch {
    return [];
  }
  if (record?.isSidechain || record?.isMeta || record?.isCompactSummary || record?.forkedFrom) return [];
  if (record?.type === 'attachment' && record.attachment?.type === 'queued_command') return said('user', record.attachment.prompt);
  if (record?.type !== 'user' && record?.type !== 'assistant') return [];
  const content = record.message?.content;
  if (typeof content === 'string') return said(record.type, content);
  return (Array.isArray(content) ? content : []).flatMap((block) => blockEvents(record.type, block));
}

function readFrom(path, from) {
  const fd = openSync(path, 'r');
  try {
    const bytes = Buffer.alloc(Math.max(0, statSync(path).size - from));
    return bytes.subarray(0, readSync(fd, bytes, 0, bytes.length, from));
  } finally {
    closeSync(fd);
  }
}

export function claudeTranscript(path) {
  return transcript({
    path,
    size: () => statSync(path).size,
    * records(from) {
      const bytes = readFrom(path, from);
      let position = 0;
      for (let end = bytes.indexOf(0x0a); end !== -1; end = bytes.indexOf(0x0a, position)) {
        const events = eventsOf(bytes.toString('utf8', position, end));
        position = end + 1;
        yield { end: from + position, events };
      }
    },
  });
}
