#!/usr/bin/env node
import { commandPlace, runCommand } from './adapters/command-line.mjs';
import { projectPorts } from './compose.mjs';
import { startCorpus } from './core/start-corpus.mjs';

const usage = `usage: bootstrap.mjs [project-dir]

Create .learnings/ with the entry templates at the project root, unless the project removed it by decision.
The root is the nearest directory at or above project-dir that holds .git, else project-dir itself. A linked worktree
resolves to its main checkout. git is never run.
With no project-dir and no .git, it is CLAUDE_PROJECT_DIR when that holds the working directory, else the nearest
directory at or above the working directory that holds .learnings/.
exit: 0 created or already present | 1 error | 2 usage | 3 absent-by-decision, nothing written`;

runCommand(import.meta.url, {
  usage,
  main: (argv) => (argv.length > 1 ? undefined : startCorpus(projectPorts(commandPlace(argv[0])).corpora)),
});
