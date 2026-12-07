#!/usr/bin/env node
import { commandPlace, readInput, runCommand } from './adapters/command-line.mjs';
import { projectPorts } from './compose.mjs';
import { attempt, captureEntry, checkedEntries } from './core/append-entry.mjs';
import { retryFailed } from './core/failed-captures.mjs';

const FLAGS = ['--keep-ids', '--retry'];

const usage = `usage:
  append.mjs [--keep-ids] [project-dir] < entries    append each entry on stdin to the project's one corpus
  append.mjs --retry [project-dir]                   append what an earlier capture could not write

A new entry starts with "## [LRN] category", "## [ERR] command" or "## [FEAT] capability": the step issues the id,
and adds **Logged** when it is missing. Every entry is checked before the first one is appended.
--keep-ids is for merging corpora: each entry keeps the id it carries, and one whose id is already in the corpus is
refused.
exit: 0 all appended | 1 at least one was not | 2 usage`;

runCommand(import.meta.url, {
  usage,
  main(argv) {
    const flags = argv.filter((arg) => arg.startsWith('-'));
    const dirs = argv.filter((arg) => !arg.startsWith('-'));
    if (dirs.length > 1 || flags.length > 1 || flags.some((flag) => !FLAGS.includes(flag))) return undefined;
    const ports = projectPorts(commandPlace(dirs[0]));
    if (flags.includes('--retry')) return { outcomes: retryFailed(ports) };
    const keepId = flags.includes('--keep-ids');
    return { outcomes: checkedEntries(readInput(), keepId).map((entry) => attempt(() => captureEntry(entry, { ...ports, keepId }), entry.split('\n')[0])) };
  },
});
