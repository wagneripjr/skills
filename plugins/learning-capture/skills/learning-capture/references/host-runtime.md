# Host runtime: Claude Code and Codex

The skill behaves the same on either host. What differs is how it is invoked, what the fault nudge can see, and the capture at session stop, which only Claude Code has.

Resolve bundled paths from the installed `SKILL.md`, never from the project's working directory. `<skill-dir>` is the directory that holds `SKILL.md`, and `<plugin-root>` is two levels above it. Quote every path. `.learnings/` sits at the project's root, git repository or not, and a linked worktree uses its main checkout's. `<project-dir>` is the directory the session was opened in, and `<corpus>` is the absolute path bootstrap prints.

| Capability | Claude Code | Codex |
|---|---|---|
| Invocation | `/learning-capture`, or the Skill tool with `learning-capture:learning-capture` | `$learning-capture:learning-capture` |
| Bootstrap `.learnings/` | Bash: `node "<skill-dir>/scripts/bootstrap.mjs" "<project-dir>"` | Terminal execution, same command |
| Append entries | Bash: `node "<skill-dir>/scripts/append.mjs" "<project-dir>"`, entries on stdin | Terminal execution, same command |
| Append what an earlier capture could not | Bash: `node "<skill-dir>/scripts/append.mjs" --retry "<project-dir>"` | Terminal execution, same command |
| Extract a skill | Bash: `node "<skill-dir>/scripts/extract-skill.mjs" <name> [--dry-run]` | Terminal execution, same command |
| Machine-local capture (absent-by-decision) | The append step writes it; bootstrap prints the folder as `machine-local:` | Same folder. If the sandbox refuses the write, the step says the entry is saved nowhere: put it in the reply |
| Fault nudge | `PostToolUse` on `Bash`, from `hooks/hooks.json` | `PostToolUse` on `Bash`, from `hooks/codex-hooks.json` |
| Capture at session stop | `Stop`, from `hooks/hooks.json` | None |
| Failure notice | `SessionStart` | `SessionStart` |

Both hosts run the same `hooks/error-detector.mjs`, and on both it stays silent unless the project's root has a `.learnings/` directory. Claude Code gives every hook the session's directory in `CLAUDE_PROJECT_DIR`, so a `cd` into another project does not change which corpus is meant. Where that variable is missing, the nudge starts from the working directory.

**The nudge reads output only.** Neither host gives this hook an exit code for a shell command, so it relies on the output patterns and the `0 failed` / `all tests passed` override. In Claude Code, a command that exits non-zero does not reach it at all (seen on 2.1.337). Expect a nudge after a successful command that printed failure vocabulary, and log a plain failure without waiting for one. The nudge is a prompt to consider logging, never a verdict: read the output before filing an entry.

## Capture at session stop

**What runs.** Each time Claude Code finishes a reply, and the transcript has grown by 10,000 bytes since the last capture, a background process sends the new span to `claude -p` on the Haiku model and appends what it proposes. The span is trimmed first: long tool results are cut, and injected and subagent text is left out. The headings and first lines of recent entries go with it, so that the worker does not repeat them. The worker has no tools, hooks, plugins or MCP servers, and a file path mentioned in the span is not opened. The session never waits for it.

**What turns it on.** The `.learnings/` folder at the project root, and nothing else. A project without the folder is left alone: no worker starts and nothing is created.

**What it costs.** It spends the model quota, or the API credit, of whoever runs the session. If `ANTHROPIC_API_KEY` is set in the environment, `claude -p` uses that key. On the 16 synthetic spans it was measured on, a run took a median of 2,760 input tokens and 761 output tokens. A busy session starts several runs: in the six sessions used to size it, 39 replies started 25 runs, with about 4,000 tokens of transcript each on average and 20,500 at most. One run reads about 30,000 tokens of transcript at most, and a longer span takes more runs.

**Who pays in a shared repository.** If `.learnings/` is tracked, everyone who clones the repository and has this plugin installed captures on their own quota.

**How to turn it off.** Remove the `.learnings/` folder. Also add `.learnings/` to `.gitignore`, so that no later session recreates it. The `.gitignore` line alone does not turn it off while the folder exists: that is how a corpus is kept local to one developer. Disabling the plugin turns it off everywhere.

**When it fails.** The same span is tried at the next stop, three times at most. The failure and any entry that could not be written are kept, and the next session of the project is told. To drop a kept entry instead of appending it, delete the file the message names. If a message names a leftover `.append.lock`, delete that file once no append is running.

**Where it keeps its state.** `$XDG_STATE_HOME/learning-capture`, or `~/.local/state/learning-capture`: how far each transcript was read, what could not be written, and the machine-local entries of projects that removed their corpus. Versions before 1.1.0 wrote those machine-local entries to a `learnings.md` in the host's per-project memory folder, and that file is still worth reading.

**Codex has no stop-time capture.** Codex documents its transcript format as unstable, so this version does not read it. Log during the session there. Tested with Claude Code 2.1.337; an older version without `--safe-mode` reports each run as failed.

## Without node

If `node` is missing, the scripts cannot run and no hook fires. Say so, and put the entry in your reply.
