import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { workerArgv } from '../../plugins/learning-capture/skills/learning-capture/scripts/adapters/claude-client.mjs';
import { claudeTranscript } from '../../plugins/learning-capture/skills/learning-capture/scripts/adapters/claude-transcript.mjs';
import { digest } from '../../plugins/learning-capture/skills/learning-capture/scripts/adapters/paths.mjs';
import { INSTRUCTIONS, SCHEMA } from '../../plugins/learning-capture/skills/learning-capture/scripts/core/proposal.mjs';

const SPANS = fileURLToPath(new URL('../../tests/fixtures/stop-capture-spans/', import.meta.url));
const RESULTS = join(SPANS, 'RESULTS.json');
const json = (path) => JSON.parse(readFileSync(path, 'utf8'));

export const workerHash = () => digest(JSON.stringify(workerArgv({ instructions: INSTRUCTIONS, schema: SCHEMA, model: 'model' }))).slice(0, 16);
export const readResult = () => json(RESULTS);
export const writeResult = (result) => writeFileSync(RESULTS, `${JSON.stringify(result, null, 2)}\n`);

export function spans() {
  return readdirSync(SPANS).filter((name) => name.endsWith('.jsonl')).map((name) => name.slice(0, -'.jsonl'.length)).sort()
    .map((slug) => ({ slug, transcript: claudeTranscript(join(SPANS, `${slug}.jsonl`)), ...json(join(SPANS, `${slug}.expected.json`)) }));
}
