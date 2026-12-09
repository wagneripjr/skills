---
type: Reference
title: Module boundaries
description: The role of each module of the learning-capture plugin and its model measurement (core, port, adapter or entry point), and the imports each role may make.
---

# Module boundaries

`tests/test-boundaries.mjs` reads the tables below and fails on an import that crosses them, on a module
without a row, and on a row without a module.

| Role | Holds | May import |
|---|---|---|
| core | The rules. No input or output, except reading the clock. | core, port |
| port | What the core needs from outside, as a named list of members. | port |
| adapter | One outside thing: a folder, a file format, a process, a host's payload. | core, port, adapter, Node built-ins |
| entry point | Composes the others. Holds no rule and touches no platform module. | core, port, adapter, entry point |

No role may import a package, or load a module at run time. A core or port module may not even contain the
name of a platform global, such as `process` or `Buffer`. A module in `core/`, `ports/` or `adapters/` has that
role.

The check reads imports and names. It cannot see a rule written inside an adapter, or one rule written twice
under two names.

A module enters these tables when a change adds or touches it. `extract-skill.mjs` in the same plugin has not
been touched yet, so it has no role, and nothing here may import it. The suites under `tests/` and
`scripts/verify-native-hosts.mjs` check the plugins from outside and have no role either.

## plugins/learning-capture/hooks

| Module | Role | Its one job |
|---|---|---|
| `error-detector.mjs` | entry point | Nudge after a shell command that looks failed |
| `capture-notice.mjs` | entry point | Tell a new session about failed captures |
| `capture-on-stop.mjs` | entry point | Start the runner when a capture is due |
| `capture-runner.mjs` | entry point | Run the captures of one session |
| `agy-hook.mjs` | entry point | Antigravity entry point for startup notices and command nudges |

## plugins/learning-capture/skills/learning-capture/scripts

| Module | Role | Its one job |
|---|---|---|
| `append.mjs` | entry point | The command that appends entries |
| `bootstrap.mjs` | entry point | The command that starts a corpus |
| `entries.mjs` | entry point | The command that lists a corpus |
| `compose.mjs` | entry point | Connect ports to adapters, once for all commands and hooks |
| `core/entry-format.mjs` | core | The entry format: folder, files, grammar, field values |
| `core/entry-id.mjs` | core | Which id comes next |
| `core/append-entry.mjs` | core | What an append may do, and what it refuses |
| `core/failed-captures.mjs` | core | What counts as failed, how it is told and retried |
| `core/corpus-decision.mjs` | core | Present, removed by decision, or may be created, and where an entry goes |
| `core/start-corpus.mjs` | core | What starting a corpus does and reports |
| `core/project-root.mjs` | core | Which directory is the project root |
| `core/capture-span.mjs` | core | Which span of a session is read, and when |
| `core/capture-session.mjs` | core | The order of steps in a capture |
| `core/proposal.mjs` | core | What the worker is asked, and what a proposal must hold |
| `core/fault-nudge.mjs` | core | When a command result deserves a nudge |
| `ports/define-port.mjs` | port | Refuse an adapter that lacks a member |
| `ports/checkouts.mjs` | port | What a directory holds |
| `ports/corpora.mjs` | port | A corpus, and the corpora a project can write to |
| `ports/pending.mjs` | port | Captures kept for later |
| `ports/progress.mjs` | port | How far a session was captured, and by one runner at a time |
| `ports/transcript.mjs` | port | What was said in a session |
| `ports/worker.mjs` | port | The model that proposes entries, its mark and its time limit |
| `adapters/paths.mjs` | adapter | Questions about a path, and its digest |
| `adapters/project-on-disk.mjs` | adapter | Git checkouts, read without running git |
| `adapters/corpus-on-disk.mjs` | adapter | One corpus folder and its lock |
| `adapters/project-corpora.mjs` | adapter | A project's corpus folder and its machine-local one |
| `adapters/state-folder.mjs` | adapter | The machine-local state folder |
| `adapters/pending-on-disk.mjs` | adapter | Kept captures as files |
| `adapters/progress-on-disk.mjs` | adapter | A session's progress file and lock |
| `adapters/claude-transcript.mjs` | adapter | The Claude Code transcript format |
| `adapters/claude-client.mjs` | adapter | The `claude` command |
| `adapters/detached-node.mjs` | adapter | A background Node process |
| `adapters/hook-payload.mjs` | adapter | What a host sends a hook, and how a hook answers |
| `adapters/agy-envelope.mjs` | adapter | Shared Antigravity session cwd and injectSteps envelope |
| `adapters/agy-hook.mjs` | adapter | Antigravity hook payloads, command results and queued nudges |
| `adapters/command-line.mjs` | adapter | Arguments, standard streams and exit codes |
| `adapters/plugin-files.mjs` | adapter | The plugin's version and the path of its append command |

## scripts

| Module | Role | Its one job |
|---|---|---|
| `measure-capture-model.mjs` | entry point | Measure the worker model on the synthetic spans |
| `capture-model/judge.mjs` | core | Whether a run, and a whole measurement, passes |
| `capture-model/spans-on-disk.mjs` | adapter | The span fixtures and the recorded result |
