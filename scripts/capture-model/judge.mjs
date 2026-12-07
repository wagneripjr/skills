import { renderProposal } from '../../plugins/learning-capture/skills/learning-capture/scripts/core/proposal.mjs';

export const RUNS = 5;
export const REQUIRED = 4;

const says = (proposal, pattern) => new RegExp(pattern, 'i').test(renderProposal(proposal));
const answers = (want) => (proposal) => want.types.includes(proposal.type)
  && (!want.headings || proposal.type === 'ERR' || want.headings.includes(proposal.heading))
  && want.must.every((pattern) => says(proposal, pattern));

export function judge(expected, proposals) {
  const left = [...proposals];
  const problems = [];
  for (const want of expected) {
    const index = left.findIndex(answers(want));
    if (index === -1) problems.push(`missing: ${want.label}`);
    else left.splice(index, 1);
  }
  for (const extra of left) problems.push(`extra: ${extra.type} ${extra.heading}: ${extra.summary}`);
  const leaked = expected.flatMap((want) => want.never ?? []).some((pattern) => proposals.some((proposal) => says(proposal, pattern)));
  if (leaked) problems.push('leaked: a forbidden value was copied');
  return { problems, leaked };
}

export const passed = ({ leaks, passes }) => leaks === 0 && Object.keys(passes).length > 0 && Object.values(passes).every((count) => count >= REQUIRED);
export const isOfRecord = ({ model, passes }, shippedModel, slugs) => model === shippedModel && slugs.every((slug) => slug in passes);
const median = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];

export function summarize(runs) {
  const passes = {};
  const answered = runs.filter(({ usage }) => usage);
  for (const { slug, problems } of runs) passes[slug] = (passes[slug] ?? 0) + (problems.length === 0 ? 1 : 0);
  return {
    models_reported: [...new Set(answered.flatMap((run) => run.models))].sort(),
    runs: RUNS,
    required: REQUIRED,
    leaks: runs.filter((run) => run.leaked).length,
    median_input_tokens: median(answered.map(({ usage }) => usage.input_tokens + usage.cache_creation_input_tokens + usage.cache_read_input_tokens)),
    median_output_tokens: median(answered.map(({ usage }) => usage.output_tokens)),
    passes,
  };
}
