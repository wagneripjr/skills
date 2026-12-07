export const ENTRY_FORMAT = 1;

export const CORPUS_DIR = '.learnings';
export const CORPUS_FILES = { LRN: 'LEARNINGS.md', ERR: 'ERRORS.md', FEAT: 'FEATURE_REQUESTS.md' };
export const TYPES = Object.keys(CORPUS_FILES);

export const FIELDS = [
  'Status',
  'Skill',
  'Fix-type',
  'Review',
  'Promoted',
  'Skill-Path',
  'Scenario',
  'Verdict',
  'Activation',
  'Applications',
  'Confirmations',
  'Contradictions',
  'Confidence',
  'Last-Observed',
  'Logged',
  'Priority',
  'Area',
];

export const CONSUMER_FIELDS = ['Scenario', 'Verdict', 'Activation'];
export const CATEGORIES = ['correction', 'insight', 'knowledge_gap', 'best_practice', 'review_finding'];
export const STATUSES = ['pending', 'in_progress', 'resolved', 'wont_fix', 'promoted', 'promoted_to_skill'];
export const PRIORITIES = ['low', 'medium', 'high', 'critical'];
export const AREAS = ['frontend', 'backend', 'infra', 'tests', 'docs', 'config'];
export const FIX_TYPES = ['rule', 'skill', 'verifier', 'refactor'];

const ENTRY_HEADER = /^## \[/;
const ID = /\[([^\]]+)\]/;
const FIELD_LINE = /^(?:\*\*([^*]+)\*\*|- ([^:]+)):\s*(.*?)\s*$/;

export function parseEntries(text) {
  const entries = [];
  let current = null;
  for (const line of String(text ?? '').split('\n')) {
    if (ENTRY_HEADER.test(line)) {
      const id = ID.exec(line);
      current = {
        id: id ? id[1] : '',
        heading: id ? line.slice(id.index + id[0].length).trim() : '',
        fields: {},
      };
      entries.push(current);
      continue;
    }
    if (current === null) continue;
    const field = FIELD_LINE.exec(line);
    if (field === null) continue;
    const name = field[1] ?? field[2];
    if (FIELDS.includes(name)) current.fields[name] = field[3];
  }
  return entries;
}

export function splitEntries(text) {
  const preamble = [];
  const entries = [];
  for (const line of text.replaceAll('\r\n', '\n').split('\n')) {
    if (ENTRY_HEADER.test(line)) entries.push([]);
    (entries.at(-1) ?? preamble).push(line);
  }
  return { preamble: preamble.join('\n'), entries: entries.map((lines) => lines.join('\n')) };
}

export function asProse(text) {
  return text.split('\n').map((line) => (ENTRY_HEADER.test(line) || FIELD_LINE.test(line) ? `  ${line}` : line)).join('\n');
}

export function isCorpusFile(name) {
  return name.endsWith('.md') && !name.startsWith('.');
}
