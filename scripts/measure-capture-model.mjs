#!/usr/bin/env node
import { MODEL } from '../plugins/learning-capture/skills/learning-capture/scripts/adapters/claude-client.mjs';
import { runCommand } from '../plugins/learning-capture/skills/learning-capture/scripts/adapters/command-line.mjs';
import { workerPort } from '../plugins/learning-capture/skills/learning-capture/scripts/compose.mjs';
import { takeSpan } from '../plugins/learning-capture/skills/learning-capture/scripts/core/capture-span.mjs';
import { workerInput } from '../plugins/learning-capture/skills/learning-capture/scripts/core/proposal.mjs';
import { isOfRecord, judge, passed, RUNS, summarize } from './capture-model/judge.mjs';
import { spans, workerHash, writeResult } from './capture-model/spans-on-disk.mjs';

function measure(worker, { slug, transcript, corpus, entries }) {
  const input = workerInput(takeSpan(transcript.records(0), 0).text, corpus ? [{ text: corpus }] : []);
  return Array.from({ length: RUNS }, () => {
    try {
      const answer = worker.propose(input);
      return { slug, ...answer, ...judge(entries, answer.entries) };
    } catch (err) {
      return { slug, problems: [`no answer: ${err.message}`], leaked: false };
    }
  });
}

runCommand(import.meta.url, {
  usage: `usage: measure-capture-model.mjs [model] [span]   run the stop-time worker ${RUNS} times on each span; this spends quota`,
  main([model = MODEL, only, ...rest]) {
    if (rest.length > 0) return undefined;
    const all = spans();
    const runs = all.filter(({ slug }) => !only || slug === only).flatMap((span) => measure(workerPort(model), span));
    const result = { model, worker: workerHash(), measured: new Date().toISOString().slice(0, 10), ...summarize(runs) };
    if (isOfRecord(result, MODEL, all.map(({ slug }) => slug))) writeResult(result);
    const problems = runs.filter((run) => run.problems.length > 0).map((run) => `${run.slug}: ${run.problems.join(' | ')}`);
    return { outcomes: [...problems, JSON.stringify(result, null, 2)].map((text) => ({ ok: true, text })), exit: passed(result) ? 0 : 1 };
  },
});
