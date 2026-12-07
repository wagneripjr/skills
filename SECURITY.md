# Security Policy

## Scope

This repository ships eleven plugins, one directory each under `plugins/`. They are
Markdown skill definitions plus zero-dependency Node hooks and scripts (and, in `farley-score`,
a stdlib-only Python calculator) that run
**locally, inside your own Claude Code session**. There is no hosted service and no
telemetry.

Worth knowing before you install:

- Hooks in `plugins/doc-this/hooks/` run on `Skill`, `Edit`, `Write`, and `LSP` tool calls while
  that plugin is installed. They read your project files and write log lines to
  `~/.claude/logs/doc-this-gates.log`. They are deny-only gates — they never send anything
  off your machine.
- `doc-this-viewer` starts a static HTTP server bound to `127.0.0.1` only. The page it serves
  loads Mermaid and its ELK layout plugin from `cdn.jsdelivr.net` when you open a document
  containing a diagram — your browser fetches those two scripts, nothing of yours is sent. Diagrams
  degrade to a code block if the fetch fails, so the viewer works offline.
- `doc-this-reviewer`'s optional cross-review step invokes the `agy` (Antigravity) CLI, which
  sends the generated specs to a third-party model. It is opt-in, skips cleanly when `agy` is
  not installed, and is never required — but treat it as egress when you do enable it.
- `learning-capture` starts a background `claude -p` run after a Claude Code reply, in projects that
  have a `.learnings/` folder, once the transcript has grown by 10,000 bytes. It sends the new part of
  the transcript, trimmed, and the headings and first lines of recent `.learnings/` entries, through
  your own Claude client and nowhere else. If `ANTHROPIC_API_KEY` is set, the client uses that key.
  The run has no tools, hooks, plugins or MCP servers, and does not open files the transcript
  mentions. The plugin appends the entries it proposes to `.learnings/`. It is told never to copy a
  secret, which is an instruction to a model and not a guarantee: review a tracked `.learnings/`
  before you push it. Removing the folder turns the capture off. Its state is kept in
  `$XDG_STATE_HOME/learning-capture`, or `~/.local/state/learning-capture`.
- `farley-score`'s optional Jev signal judge sends each test method's source, setup and imports
  to `api.typesafe.ai`. It runs only when `TYPESAFE_API_KEY` is set, `uv` is installed, **and**
  you agree to it on that run. A key already present in your environment is not treated as
  consent. The first run downloads `typesafe-sdk` from PyPI into uv's cache. Without the judge,
  the plugin sends nothing anywhere.

## Contributor tooling

The above covers the plugins as installed. Two *development* commands in this repository also
send something off your machine, and both are opt-in:

- `tessl review run quality` — used by `tests/test-tessl-quality-gate.mjs` and documented in the
  README — uploads the reviewed plugin to tessl's hosted grading service. It is never run by the
  plugins, never run automatically, and is not required to contribute. Do not point it at a skill
  containing confidential material.
- `node scripts/measure-capture-model.mjs` sends the synthetic spans in
  `tests/fixtures/stop-capture-spans/` through your own Claude client, and spends your quota.

## Reporting a vulnerability

Email **wagneripjr@adustio.com.br** with a description and reproduction steps. Please do not
open a public issue for anything exploitable. Expect an acknowledgement within a few days.

## Supported versions

Only the latest published version of each plugin is supported. Versions are tracked in
`plugins/<name>/.claude-plugin/plugin.json` and `plugins/<name>/.tessl-plugin/plugin.json`, which
must agree.
