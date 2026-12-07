const CAPTURE_THRESHOLD = 10_000;
const MAX_FAILURES = 3;
const SPAN_CHARS = 120_000;
const SPOKEN_CHARS = 8_000;
const TOOL_CHARS = 1_200;

const clip = (text, limit) => (text.length <= limit ? text : `${text.slice(0, Math.ceil(limit * 0.6))}\n[...]\n${text.slice(-Math.floor(limit * 0.4))}`);

export function uncaptured(size, { offset, failures }) {
  const from = size < offset ? 0 : offset;
  return { from, failures, due: size - from >= CAPTURE_THRESHOLD };
}

export function progressAfterFailure({ from, failures }, to) {
  return failures + 1 < MAX_FAILURES ? { offset: from, failures: failures + 1 } : { offset: to, failures: 0 };
}

export function takeSpan(records, from, limit = SPAN_CHARS) {
  let text = '';
  let to = from;
  for (const { end, events } of records) {
    for (const event of events) text += `[${event.label}] ${clip(event.text, event.spoken ? SPOKEN_CHARS : TOOL_CHARS)}\n`;
    to = end;
    if (text.length >= limit) break;
  }
  return { text, to };
}
