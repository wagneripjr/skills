# Host runtime: Claude Code, Codex, and Antigravity

Both skills run the same way on every host. Only how they are invoked and how they ask questions differ.

Resolve bundled paths from the installed `SKILL.md`, never from the project's working directory. `<skill-dir>` is the directory that holds a skill's `SKILL.md`, and `<plugin-root>` is two levels above it. Quote every path. Paths inside the project under analysis stay relative to that project's root.

| Capability | Claude Code | Codex | Antigravity |
|---|---|---|---|
| Invocation | `/farley-score`, `/farley-score-coach` | `$farley-score:farley-score`, `$farley-score:farley-score-coach` | `/farley-score`, `/farley-score-coach` |
| Menus and questions | `AskUserQuestion`, with the labels the skill gives | The available question tool; otherwise ask in the conversation and wait for the answer | `ask_question`, with the labels the skill gives; otherwise ask in the conversation and wait |
| Hand-off to the other skill | Activate `farley-score:farley-score-coach` (or `farley-score:farley-score`) with the Skill tool | Tell the user to use that skill's Codex invocation from the row above, or continue in the same conversation with that skill's instructions | Read `<plugin-root>/skills/farley-score-coach/SKILL.md` (or `farley-score/SKILL.md`) with `read_file`, or tell the user to run `/farley-score-coach` (or `/farley-score`) |
| Running the calculator | Bash: `python3 "<skill-dir>/scripts/cli_calculator.py" …` | Terminal execution, same command | `run_command`, same command |
| Optional Jev judge | `uv run "<skill-dir>/scripts/jev_judge.py" <methods.json>` | Terminal execution, same command | `run_command`, same command |
| Installed version | `python3 "<skill-dir>/scripts/cli_calculator.py" --version` | same | same |

If `python3` is missing, stop and say so. Never compute the Farley Index in prose instead: a score produced that way is a guess dressed up as a measurement.
