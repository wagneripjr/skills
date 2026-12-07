import { RUN_LIMIT_MS } from '../ports/worker.mjs';
import { appendEntry, attempt } from './append-entry.mjs';

const SHOWN = 5;

const failed = (pending, now = Date.now()) => pending.list().filter(({ unfinished, at }) => !unfinished || now - Date.parse(at) > RUN_LIMIT_MS);
const inert = (text) => String(text).replace(/\s+/g, ' ').replace(/[<>]/g, '').slice(0, 200);

export function failureNotice(pending, root, retryCommand) {
  const items = failed(pending);
  if (items.length === 0) return null;
  const lines = items.slice(0, SHOWN).map((item) => `- ${item.kind === 'run' ? 'a capture run failed' : 'an entry was not written'}: ${inert(item.reason)}`);
  if (items.length > SHOWN) lines.push(`- and ${items.length - SHOWN} more`);
  return `<learning-capture-failed>\n${items.length} learning capture(s) for ${root} did not reach its corpus:\n${lines.join('\n')}\nTell the user, then run this to append the kept entries and list the failed runs:\n${retryCommand}\n</learning-capture-failed>`;
}

export function retryFailed({ corpora, pending }) {
  return failed(pending).map((item) => {
    if (item.kind === 'entry') {
      const outcome = attempt(() => appendEntry(item.entry, { corpora, pending, keepId: item.keepId, retry: true }), item.path);
      return outcome.ok ? outcome : { ok: false, text: `${outcome.text}\n${item.entry}` };
    }
    if (item.kind !== 'run') return { ok: false, text: `not readable: ${item.path}: ${item.reason}` };
    pending.clear(item.key);
    return { ok: true, text: `capture run failed ${item.at}: ${item.reason}\n  not captured: bytes ${item.from}-${item.to} of ${item.transcript}` };
  });
}
