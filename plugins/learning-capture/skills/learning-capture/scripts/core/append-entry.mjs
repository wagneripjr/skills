import { destination, NoCorpus } from './corpus-decision.mjs';
import { CATEGORIES, CONSUMER_FIELDS, CORPUS_FILES, parseEntries, splitEntries, STATUSES, TYPES } from './entry-format.mjs';
import { nextId } from './entry-id.mjs';

const NEW_HEADER = new RegExp(`^## \\[(${TYPES.join('|')})\\][ \\t]+(\\S.*?)[ \\t]*$`);
const KEPT_HEADER = new RegExp(`^## \\[((${TYPES.join('|')})-[^\\]\\s]+)\\]`);

export class Refusal extends Error {}

function newEntry(entry) {
  const [header, ...rest] = entry.split('\n');
  const match = NEW_HEADER.exec(header);
  if (!match) throw new Refusal(`"${header}" does not open a new entry: write "## [LRN] category", "## [ERR] command" or "## [FEAT] capability", without an id, and indent a line like this inside pasted output`);
  const [, type, heading] = match;
  if (type === 'LRN' && !CATEGORIES.includes(heading)) throw new Refusal(`unknown category "${heading}" (expected ${CATEGORIES.join(' | ')})`);
  const { fields } = parseEntries(entry)[0];
  if (!STATUSES.includes(fields.Status)) throw new Refusal(`**Status** reads "${fields.Status ?? ''}" (expected ${STATUSES.join(' | ')}); the last Status line at column 0 counts, so indent one inside pasted output`);
  const reserved = CONSUMER_FIELDS.filter((name) => name in fields);
  if (reserved.length > 0) throw new Refusal(`${reserved.join(', ')} belongs to a consumer; capture never writes it`);
  const body = rest.join('\n').trim();
  return { type, body, render: (id, date) => `## [${id}] ${heading}\n\n${fields.Logged ? '' : `**Logged**: ${date.toISOString()}\n`}${body}` };
}

function keptEntry(entry) {
  const match = KEPT_HEADER.exec(entry);
  if (!match) throw new Refusal(`"${entry.split('\n')[0]}" carries no id to keep; indent a line like this inside pasted output`);
  return { id: match[1], type: match[2], body: entry, render: () => entry };
}

const read = (entry, keepId) => (keepId ? keptEntry(entry) : newEntry(entry));

export function checkedEntries(text, keepId) {
  const { preamble, entries } = splitEntries(text);
  try {
    if (preamble.trim() !== '' || entries.length === 0) throw new Refusal('the input must hold entries, each starting with "## [" at column 0');
    for (const entry of entries) read(entry.trim(), keepId);
  } catch (err) {
    throw new Refusal(`nothing was appended: ${err.message}`);
  }
  return entries.map((entry) => entry.trim());
}

function takenIds(corpus) {
  return corpus.files().flatMap(({ text }) => parseEntries(text)).map((entry) => entry.id);
}

function alreadyWritten(corpus, body) {
  for (const { path, text } of corpus.files()) {
    const written = splitEntries(text).entries.find((entry) => entry.includes(body));
    if (written) return { id: parseEntries(written)[0].id, path };
  }
  return null;
}

function settle(pending, entry) {
  try {
    pending.clear(entry);
  } catch {
    return;
  }
}

export function appendEntry(text, { corpora, pending, keepId = false, retry = false, date = new Date() }) {
  const entry = text.trim();
  const { id: kept, type, body, render } = read(entry, keepId);
  const corpus = destination(corpora);
  return corpus.exclusively(() => {
    if (retry && !pending.has(entry)) throw new Refusal('another session has just appended it');
    const written = retry ? alreadyWritten(corpus, body) : null;
    if (written) {
      settle(pending, entry);
      return written;
    }
    const taken = takenIds(corpus);
    if (taken.includes(kept)) throw new Refusal(`${kept} is already in ${corpus.path}`);
    const id = kept ?? nextId(type, taken, date);
    const rendered = render(id, date);
    const path = corpus.add(CORPUS_FILES[type], rendered.endsWith('\n---') ? rendered : `${rendered}\n\n---`);
    settle(pending, entry);
    return { id, path };
  });
}

export function captureEntry(text, { keepRefused = false, ...options }) {
  try {
    return appendEntry(text, options);
  } catch (err) {
    if (err instanceof NoCorpus || (err instanceof Refusal && !keepRefused)) throw err;
    const entry = text.trim();
    let kept;
    try {
      kept = options.pending.keep(entry, { kind: 'entry', reason: err.message, keepId: options.keepId ?? false, entry });
    } catch (stateError) {
      throw new Error(`${err.message}. It could not be kept for a retry either (${stateError.message}), so this entry is saved nowhere`);
    }
    throw new Error(`${err.message}. Kept in ${kept}; append it with append.mjs --retry`);
  }
}

export function attempt(append, label) {
  try {
    const { id, path } = append();
    return { ok: true, text: `appended: ${id} ${path}` };
  } catch (err) {
    return { ok: false, text: `not appended: ${label}: ${err.message}` };
  }
}
