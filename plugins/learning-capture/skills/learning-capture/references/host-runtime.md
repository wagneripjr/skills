# Host runtime: Claude Code, Codex, and Antigravity

The skill behaves the same on every host. What differs is how it is invoked, what the fault nudge can see, and the capture at session stop, which only Claude Code has.

Resolve bundled paths from the installed `SKILL.md`, never from the project's working directory. `<skill-dir>` is the directory that holds `SKILL.md`, and `<plugin-root>` is two levels above it. Quote every path. `.learnings/` sits at the project's root, git repository or not, and a linked worktree uses its main checkout's. `<project-dir>` is the directory the session was opened in, and `<corpus>` is the absolute path bootstrap prints.

| Capability | Claude Code | Codex | Antigravity |
|---|---|---|---|
| Invocation | `/learning-capture`, or the Skill tool with `learning-capture:learning-capture` | `$learning-capture:learning-capture` | `/learning-capture` |
| Bootstrap `.learnings/` | Bash: `node "<skill-dir>/scripts/bootstrap.mjs" "<project-dir>"` | Terminal execution, same command | `run_command`, same command |
| Append entries | Bash: `node "<skill-dir>/scripts/append.mjs" "<project-dir>"`, entries on stdin | Terminal execution, same command | `run_command`, same command |
| Append what an earlier capture could not | Bash: `node "<skill-dir>/scripts/append.mjs" --retry "<project-dir>"` | Terminal execution, same command | `run_command`, same command |
| Extract a skill | Bash: `node "<skill-dir>/scripts/extract-skill.mjs" <name> [--dry-run]` | Terminal execution, same command | `run_command`, same command |
| Machine-local capture (absent-by-decision) | The append step writes it; bootstrap prints the folder as `machine-local:` | Same folder. If the sandbox refuses the write, the step says the entry is saved nowhere: put it in the reply | Same folder. If the sandbox refuses the write, the step says the entry is saved nowhere: put it in the reply |
| Fault nudge | `PostToolUse` on `Bash`, from `hooks/hooks.json` | `PostToolUse` on `Bash`, from `hooks/codex-hooks.json` | `PostToolUse` on `run_command` + `PreInvocation` delivery, from root `hooks.json` |
| Capture at session stop | `Stop`, from `hooks/hooks.json` | None | None |
| Failure notice | `SessionStart` | `SessionStart` | `SessionStart`, from root `hooks.json` |

Claude Code and Codex run `hooks/error-detector.mjs`; Antigravity runs `hooks/agy-hook.mjs` against the same `faultNudge` and `failureNotice` core rules. On all three hosts the nudge stays silent unless the project's root has a `.learnings/` directory. Claude Code gives every hook the session's directory in `CLAUDE_PROJECT_DIR`, so a `cd` into another project does not change which corpus is meant; Antigravity supplies `cwd` / `workspacePaths` in the hook stdin payload (the hook process itself starts in the plugin directory). Where no session directory is supplied, the nudge stays silent on Antigravity rather than probing the plugin directory.

**What the nudge reads — why the three hosts differ.** All three hosts call the same `faultNudge` rule, but each host gives the hook different evidence:

- **Claude Code (2.1.337):** does not emit `PostToolUse` when a `Bash` command exits non-zero, and sends only `stdout` and `stderr` (no exit code) for commands that do reach `PostToolUse`. The nudge therefore relies on output patterns and the `0 failed` / `all tests passed` override — it can fire on an exit-0 command whose output carries failure vocabulary, and misses plain non-zero exits.
- **Codex:** sends a bare output string with no exit code, so it also relies on output patterns and the `0 failed` / `all tests passed` override.
- **Antigravity (`agy` 1.5.27):** emits `PostToolUse` on both zero and non-zero `run_command` exits and includes `Command exited with code N.` plus command output in `result`, alongside `rootConversationId` (used to stay silent inside subagents). Because the same `faultNudge` rule sees an explicit exit code, Antigravity stays silent on exit 0 even with failure vocabulary and nudges on non-zero exits whose output matches failure patterns. Because Antigravity `PostToolUse` output cannot inject context directly without replacing the tool result, any nudge is queued per conversation — omitting command text so credentials in a command line are never persisted between hook calls — and delivered on the next `PreInvocation` via `injectSteps`. When a command is still running in the background or `result` carries no unambiguous exit code, the outcome is treated as unobserved — never recorded as a success — and stays silent unless a tool error is reported.

Expect a nudge only when the active host can observe a matching failure, and log a plain failure without waiting for one. The nudge is a prompt to consider logging, never a verdict: read the output before filing an entry.

## Capture at session stop

**What runs.** Each time Claude Code finishes a reply, and the transcript has grown by 10,000 bytes since the last capture, a background process sends the new span to `claude -p` on the Haiku model and appends what it proposes. The span is trimmed first: long tool results are cut, and injected and subagent text is left out. The headings and first lines of recent entries go with it, so that the worker does not repeat them. The worker has no tools, hooks, plugins or MCP servers, and a file path mentioned in the span is not opened. The session never waits for it.

**What turns it on.** The `.learnings/` folder at the project root, and nothing else. A project without the folder is left alone: no worker starts and nothing is created.

**What it costs.** It spends the model quota, or the API credit, of whoever runs the session. If `ANTHROPIC_API_KEY` is set in the environment, `claude -p` uses that key. On the 16 synthetic spans it was measured on, a run took a median of 2,760 input tokens and 761 output tokens. A busy session starts several runs: in the six sessions used to size it, 39 replies started 25 runs, with about 4,000 tokens of transcript each on average and 20,500 at most. One run reads about 30,000 tokens of transcript at most, and a longer span takes more runs.

**Who pays in a shared repository.** If `.learnings/` is tracked, everyone who clones the repository and has this plugin installed captures on their own quota.

**How to turn it off.** Remove the `.learnings/` folder. Also add `.learnings/` to `.gitignore`, so that no later session recreates it. The `.gitignore` line alone does not turn it off while the folder exists: that is how a corpus is kept local to one developer. Disabling the plugin turns it off everywhere.

**When it fails.** The same span is tried at the next stop, three times at most. The failure and any entry that could not be written are kept, and the next session of the project is told. To drop a kept entry instead of appending it, delete the file the message names. If a message names a leftover `.append.lock`, delete that file once no append is running.

**Where it keeps its state.** `$XDG_STATE_HOME/learning-capture`, or `~/.local/state/learning-capture`: how far each transcript was read, what could not be written, and the machine-local entries of projects that removed their corpus. Versions before 1.1.0 wrote those machine-local entries to a `learnings.md` in the host's per-project memory folder, and that file is still worth reading.

**Codex has no stop-time capture.** Codex documents its transcript format as unstable, so this version does not read it. Log during the session there. Tested with Claude Code 2.1.337; an older version without `--safe-mode` reports each run as failed.

**Antigravity has no stop-time capture (`capture-on-stop.mjs` is not carried).** Measured on `agy` 1.5.27, Antigravity writes its own step-based `transcript.jsonl` schema rather than Claude Code's message schema, and the measured stop-time worker requires `claude -p` with Claude-specific isolation flags (`--safe-mode`, `--tools ''`, `--strict-mcp-config`) and a model measured on Claude transcripts. Log during the session there.

## Without node

If `node` is missing, the scripts cannot run and no hook fires. Say so, and put the entry in your reply.
