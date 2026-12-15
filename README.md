# wagner-skills

A marketplace of **eleven plugins** — ten standalone engineering tools you install one at a
time, and a reverse-engineering pipeline that turns a legacy codebase into traceable, ATDD-ready
specifications. Each plugin supports **Claude Code, Codex, and Antigravity natively**, using the
same skill instructions and enforcement logic. None of the hosts require Tessl or the maintainer's
configuration.

Each plugin is a root under [`plugins/`](plugins), the layout Tessl documents for a repository
holding more than one:

```
plugins/<name>/
├─ .tessl-plugin/plugin.json         # Tessl registry manifest
├─ .claude-plugin/plugin.json        # Claude Code manifest
├─ .codex-plugin/plugin.json         # Codex manifest and public skill selection
├─ .antigravity-plugin/plugin.json   # Antigravity manifest
├─ hooks.json                        # Antigravity root hooks (when the plugin has hooks)
├─ skills/<name>/SKILL.md
├─ evals/                            # scenarios, when the skill has them
└─ .tesslignore
```

## Install

Install only what you want. Runtime prerequisites are Node ≥18 and Git. The doc-this discovery
recipes additionally use `jq` and a POSIX-compatible shell. CI exercises Node 22 on Linux and
macOS; the discovery recipes are not a native Windows portability guarantee.

### Claude Code

```bash
claude plugin marketplace add wagneripjr/skills

claude plugin install postmortem@wagner-skills-marketplace
claude plugin install okf-maintain@wagner-skills-marketplace
claude plugin install doc-this@wagner-skills-marketplace
```

Restart Claude Code to apply. There is no bundle to install and nothing to disable afterwards —
a plugin you did not install costs no context and spawns no hooks.

### Codex

```bash
codex plugin marketplace add wagneripjr/skills --ref master
codex plugin add postmortem@wagner-skills-marketplace
codex plugin add okf-maintain@wagner-skills-marketplace
codex plugin add doc-this@wagner-skills-marketplace
```

Restart Codex, review and enable the installed hooks with `/hooks`, and invoke
`$postmortem:postmortem`, `$okf-maintain:okf-maintain`, or `$doc-this:doc-this`.
Native plugin skills use `$plugin:skill`; short names do not explicitly select them.
Codex exposes four doc-this entry points: `doc-this`,
`doc-this-help`, `doc-this-promote`, and `doc-this-viewer`. The ten workers are bundled instructions
dispatched by the orchestrator, not independently discoverable skills. Enable Codex subagent
support for discovery runs; the pipeline does not silently run workers inline when it is absent.

Host hook trust and Node availability are prerequisites for mechanical enforcement. Review hooks
again after an update when their commands change. The CLI verification baseline is Codex 0.154.0
and Claude Code 2.1.273; run the host smoke check below against other versions.

### Antigravity (`agy` 1.5.27)

Every plugin ships `.antigravity-plugin/plugin.json` and, for the three plugins with hooks
(`doc-this`, `learning-capture`, `okf-maintain`), a root `hooks.json` so Antigravity loads them
natively without converting the Claude Code manifest.

Install from the GitHub repository. `agy` clones it and installs every plugin under `plugins/`
at user scope in one run; run it again to update:

```bash
agy plugin install https://github.com/wagneripjr/skills
agy plugin list
```

`agy` refuses the catalog name (`agy plugin install postmortem@wagner-skills-marketplace` fails with
`unknown marketplace`) and the owner/repository shorthand (`agy plugin install wagneripjr/skills` fails
with `install target must be a directory`); only the full URL works. Do not pipe the install
through `head`: closing the pipe stops it after the first plugins.

To try a local change, install from the checkout instead, or copy selected plugins into a workspace's
`.agents/plugins/<name>/` directory:

```bash
# User scope from a local checkout (one plugin at a time)
agy plugin install ./plugins/postmortem

# Or validate each plugin locally
agy plugin validate ./plugins/okf-maintain
```

What `agy` 1.5.27 accepts as a catalog: `agy plugin validate <marketplace.json>` accepts only an
HTTPS archive feed where each plugin entry carries `name`, `version`, and
`source: { type?: "archive", url: "https://...", sha256: "<64-hex>" }` (fetching each `.zip` over
HTTPS to verify it), rejecting both Claude's path-string sources and Codex's `local` sources.
`agy` 1.5.27 also has no CLI command to register a third-party marketplace, which is why the
repository URL above is the install form. For workspace-scoped installation, place the plugin folder in `<workspace>/.agents/plugins/<name>/` (or reference a
directory inside the workspace from `<workspace>/.agents/plugins.json`; paths outside the workspace
are not loaded).

Notes on Antigravity parity (verified on `agy` 1.5.27):

- **Per-skill host exposure**:
  - Solo plugins (`agent-cli`, `airflow-dags`, `human-cli`, `learning-capture`, `okf-maintain`,
    `platform-sre-kubernetes`, `postmortem`, `prototype-spike`, `requirements-elicitation`) and
    `farley-score` (`farley-score`, `farley-score-coach`): expose the same skills as Claude Code
    and Codex, invoked as `/<skill>` (matching Claude Code's slash slot).
  - `doc-this` (14 skills): skill discovery exposes all 14 `skills/*/SKILL.md` folders (matching
    Claude Code, because `.antigravity-plugin/plugin.json` cannot restrict `skills/`), while
    worker dispatch for the 10 workers (`doc-this-scout`, `doc-this-code-analyst`,
    `doc-this-detective`, `doc-this-architect`, `doc-this-writer`, `doc-this-reviewer`,
    `doc-this-tracer`, `doc-this-visor`, `doc-this-data-master`, `doc-this-design-system`) follows
    Codex's subagent + `DOC_THIS_WORKER=` marker protocol via `invoke_subagent` / `send_message`.
- **`okf-maintain` skill body cap**: `skills/okf-maintain/SKILL.md` has a 27,798-byte body, which
  exceeds Antigravity's 24,000-byte slash-load cap. Its `SessionStart` hook tells the session the
  installed path so it reads the full `SKILL.md` from disk with `read_file`.
- **Non-carried hooks**: `doc-this-lsp-budget.mjs` and `doc-this-lsp-timing.mjs` (Antigravity has
  no built-in `LSP` tool with `{ operation, filePath }` fields), and `learning-capture`'s
  `capture-on-stop.mjs` (Antigravity writes its own step-based `transcript.jsonl` schema and the
  measured worker requires `claude -p`). Direct inline `Skill`-tool interception also has no hook
  event in Antigravity; `doc-this`'s five dispatch/phase/checkpoint/coverage/artifact gates enforce
  worker dispatch on `invoke_subagent` and `send_message` with `DOC_THIS_WORKER=`.
- **Fail-open behavior and time bounds (measured on `agy` 1.5.27 at workspace scope; not measured
  at user or organization scope)**: a `PreToolUse` hook process that exits non-zero, times out, or
  fails to start lets the tool call run; a `PreToolUse` hook that exits `0` with `{}` blocks the
  tool call. Inside `doc-this`'s carrier, one budget starts before stdin is read (2s per
  asynchronous wait, 7s total, shorter than the 10s `hooks.json` timeout): it bounds asynchronous
  checks and stdin reading, answers `{"decision":"allow"}` if an asynchronous wait expires or
  fails, and exits as soon as the decision is printed. Synchronous file work inside Node cannot be
  interrupted by that timer; past the 10s `hooks.json` budget, `agy` itself decides (measured at
  workspace scope as letting the call through). For `write_file` with `Append: true`, the carrier
  decides first whether the describe-only gate governs the target and reads only a regular file
  inside the session workspace (never through a symlink, up to 1 MiB); missing files are judged on
  the appended text, and anything that cannot be read safely is let through.

### Updates and removal

```bash
claude plugin marketplace update wagner-skills-marketplace
claude plugin update doc-this@wagner-skills-marketplace

codex plugin marketplace upgrade wagner-skills-marketplace
codex plugin add doc-this@wagner-skills-marketplace

# Antigravity: rerun the install; it replaces the installed plugins
agy plugin install https://github.com/wagneripjr/skills
```

Repeat the last command for each installed plugin, then restart that host. Codex uses `add` again
to install the refreshed plugin; `plugin update` is not a command in the tested version.
Remove with `claude plugin uninstall <name>@wagner-skills-marketplace` or
`codex plugin remove <name>@wagner-skills-marketplace`.

Existing users of the copied Codex adaptations should follow
[the configuration migration handoff](CODEX-MIGRATION.md) to avoid duplicate skills and hooks.

### On the Tessl registry

The same eleven plugins are published to the [Tessl](https://tessl.io) registry, versioned
independently so a fix to one ships without republishing the rest:

```bash
tessl install wagneripjr/postmortem      # one skill
tessl install wagneripjr/doc-this        # the whole pipeline
```

Publishing is automatic on every push to `master` (`.github/workflows/tessl-publish.yml`) and is a
maintainer step — it needs a workspace API key stored as the `TESSL_TOKEN` repository secret.
Contributors never need one.

Tessl remains optional. Its generic hooks use a `tessl hook run` dispatcher; `nativeHooks` can
install host-specific registrations. Neither translates this pipeline's worker protocol or
multi-file patch checks. Use the native marketplace installation above for the hook integrations
described here; the existing Tessl manifests do not install these hooks.

## The skills

| Plugin | What it does |
|---|---|
| `agent-cli` | Design and score CLIs meant for **AI agents** — JSON on stdout, diagnostics on stderr, `--help-json` introspection, semantic exit codes. Scores 0–21 across 7 axes. |
| `learning-capture` | Captures errors, corrections, missing capabilities and better approaches as structured entries in `.learnings/`, so the next session inherits what this one learned. The entry grammar is a published contract with a fixture corpus any reader can test against. The `.learnings/` folder is the opt-in. Where it exists, shell output that looks like an error gets a nudge to log it, and in Claude Code a background worker on Haiku reads the session as it grows and appends what was learned. **That spends your own model quota, also in a repository you cloned whose `.learnings/` is tracked**; removing the folder turns it off ([cost and details](plugins/learning-capture/skills/learning-capture/references/host-runtime.md#capture-at-session-stop)). A repository that gitignores `.learnings/` and has no such directory is left alone, and entries you log go to machine-local memory. |
| `human-cli` | The sibling for **human** CLIs — naming grammar, prompts with flag bypasses, colors, progress, error messages with resolution URLs, XDG paths, shell completions. Same 0–21 rubric. |
| `airflow-dags` | Apache Airflow 3 DAG authoring — TaskFlow API, asset-driven scheduling, XCom, deferrable operators, dynamic task mapping, multi-layer test suites. 12 reference docs. |
| `platform-sre-kubernetes` | SRE-focused Kubernetes production deployments and manifest review. |
| `okf-maintain` | Adopts the [Open Knowledge Format](https://github.com/GoogleCloudPlatform/open-knowledge-format) v0.2 in a repo and keeps the bundle healthy — frontmatter repair, generated `index.md` chained from the project root, `log.md` and in-document changelogs removed because git already holds history, and `CLAUDE.md`/`AGENTS.md`/`GEMINI.md` pointed at the index so `docs/` is never grepped for a document's identity. Ships one hook: in a repository that has adopted OKF (an `okf.yaml` is the opt-in), editing a document regenerates the indexes above it, so the catalog cannot drift from the corpus between manual runs. |
| `farley-score` | Scores test-suite **quality**, not coverage, against Dave Farley's 8 Properties of Good Tests: a weighted 0–10 Farley Index with per-property evidence, tautology-theatre and mock anti-pattern detection, and the five worst tests. Read-only; the arithmetic runs in a bundled `python3` calculator. Includes `farley-score-coach` for Socratic practice. A port of Bernard McCarty's MIT plugin — see [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md). |
| `postmortem` | Production-incident postmortems with a numbered spine — impact and blast radius with per-service evidence, timeline, root cause with mechanism plus five whys plus discarded hypotheses, empirical proof, palliative vs root fix. |
| `prototype-spike` | Turns a requirement into one self-contained clickable HTML file that doubles as a design spike. Rebuilds existing screens at high fidelity from real source with `file:line` citations; the control panel *is* the set of open questions. |
| `requirements-elicitation` | Analyzes PRDs and feature specs for gaps, generates clarifying questions for PMs and engineers, assesses technical risk. |

## doc-this

Reverse-engineers a legacy codebase into ATDD-ready, traceable specs. Run `/doc-this` in Claude Code
or `$doc-this:doc-this` in Codex in any
legacy project; the orchestrator handles the first-run handshake and dispatches the pipeline.

```
Scout → Code Analyst → Detective → Architect → Writer → Reviewer → doc-this-promote → docs/
```

Optional agents run at any point: Tracer (logs/traces), Visor (UI from screenshots),
Data Master (database), Design System (tokens). `/doc-this-viewer` serves a prebuilt Svelte
SPA over localhost to browse the output. `/doc-this-help` explains every agent by analogy.

It is the one plugin that bundles many skills, because its 14 skills share nine enforcement
hooks and a common `hooks/lib/` — machinery that has no per-skill home. Install it only while
reverse-engineering something: it costs roughly 3.4k tokens of skill descriptions per session
plus five Node hook spawns per `Skill` call and two per `Edit`/`Write` in Claude Code. Codex loads
only the four entry descriptions and uses one adapter per matching hook event. Both run the same
pipeline gates; Codex also checks worker continuations and each file in a patch.

### The design choices that matter

**Describe-only.** Every agent documents what exists and never proposes, judges, or invents.
No technical-debt registers, no fabricated ADR alternatives, no NFRs inferred from a timeout
pattern, no bug labels. Enforced semantically by the agents and mechanically by a
`PreToolUse` hook that fires on the staging tree only.

**Binary confidence.** Every claim is 🟢 CONFIRMED with a citation or 🔴 GAP recorded as an
open question. There is no 🟡 — a pattern-based guess is not a fact.

**Total source coverage.** A 🔴 must be *earned by reading*. It records what the repository
cannot answer, never what the pipeline did not read. Scout emits a deterministic file
manifest; the Code Analyst appends to an append-only coverage ledger with a resume cursor;
the Reviewer hard-rejects ledger/manifest mismatches and any sampling language. Token
pressure is absorbed by checkpoint-and-resume, never by skipping.

**Evidence provenance.** Every 🟢 scenario carries an `Evidence:` line — `static` from the
Writer, upgraded to `static + runtime (<artifact>)` when the Tracer matches it against real
telemetry.

Output is staged in a hidden `.doc-this-sdd/` tree so an ordinary coding session never
mistakes unpromoted specs for real docs. `doc-this-promote` is the only skill that writes to
`docs/`.

For index generation it dispatches `okf-maintain:okf-maintain`, which owns the OKF index
grammar — so install that plugin too if you intend to promote. Without it, promote falls back to
hand-writing the indexes and says so.

## Development

```bash
git clone https://github.com/wagneripjr/skills
cd skills
node tests/run-all.mjs

# Local Claude plugin development (one directory per plugin):
claude --plugin-dir ./plugins/doc-this --plugin-dir ./plugins/okf-maintain

# Claude Code and Codex native installation/loader smoke checks (does not drive Antigravity):
node scripts/verify-native-hosts.mjs
```

Editing a skill needs nothing but a text editor. One thing is worth having installed:

- **Node ≥ 18** — every script and harness in this repo is zero-dependency `.mjs`, and the
  `doc-this` hooks are `node` invocations. Without it the hooks fail open, becoming silent no-ops
  rather than errors.

`jq` is not needed to develop here. The `doc-this` agents do call it while analyzing a *target*
project, so install it before running a discovery pass.

`node tests/run-all.mjs` runs every suite in the repo. Every harness lives in `tests/`, including
the doc-this gate harnesses and the ones covering individual skills' scripts — a plugin directory
holds what ships, and a harness anywhere else is one the runner cannot reach. Individual suites
still run standalone:

```bash
node tests/test-fr-bundle-3.mjs          # tree/closure matrix
node tests/test-fr-proto-1.mjs           # prototype-spike acceptance matrix
node tests/test-okf-maintain.mjs         # okf-maintain acceptance matrix (okf.mjs index + check)
node tests/test-okf-coverage.mjs         # okf.mjs coverage — needs a real git work tree
node tests/test-okf-index-regen.mjs      # the index-regeneration hook — needs a real git work tree
node tests/test-no-shell-invocation.mjs  # no .mjs in the tree reaches a shell
node tests/test-tessl-score-parse.mjs    # how a tessl review score is read (no account needed)
node tests/test-eval-scenarios.mjs       # eval scenario shape + the `tessl eval lint` fail-open guard
node tests/test-eval-record.mjs          # the recorded eval runs + the non-activation proof
node tests/test-suite-discovery.mjs      # no harness sits where run-all.mjs cannot find it
node tests/test-doc-this-dispatch-gate.mjs  # one of the five doc-this gate harnesses
node tests/test-publication-safety.mjs   # repo-wide scan for credential-shaped material
node tests/test-native-plugins.mjs      # native packaging and public entry points
node tests/test-codex-tools.mjs         # shared patch transport and shipped-copy consistency
node tests/test-codex-doc-this.mjs      # worker gates and Codex tool integration
node tests/test-codex-okf.mjs           # multi-file index regeneration
```

[CONTRIBUTING.md](CONTRIBUTING.md) covers the version-bump rules, skill authoring conventions, and
what a PR should say.

The native host smoke check is separate from the default suite because it requires both CLIs.
It installs every plugin into temporary homes, checks discovery, updates, and removal, and drives a
real Codex tool call through a localhost mock model to prove a forbidden patch is blocked.
It also verifies that untrusted hooks stay inactive. Only the vetted temporary fixture uses an
invocation-only trust bypass; no trust approval is saved. No paid or external model request runs.
The enclosing sandbox may prevent the untrusted control's file write; the verifier reports this
and checks that native patch execution was reached. Claude skills/hooks are verified by its
native component loader and the direct hook suites; a logged-in Claude model-loop check remains
outside this account-free verifier.
Shared transport code is authored in `scripts/lib/codex-tools.mjs`, `scripts/lib/agy-tools.mjs`,
and `scripts/lib/agy-envelope.mjs`; run `node scripts/sync-host-adapters.mjs` after editing any of
them. Each plugin ships its own copy so an installation never reaches outside its plugin root; the
default suite rejects drift.

### Skill quality review (optional)

Skills here are scored with **Tessl Review** (`tessl review run quality`, npm package `tessl`),
which grades a skill's description and body on triggering, specificity, actionability,
conciseness and progressive disclosure. It is **optional** — no pull request is blocked on a
score, and you never need an account to contribute.

> **It uploads the whole skill directory to a hosted third-party service.** The review is
> bundle-aware: `SKILL.md` *and* `references/`, `scripts/` and `assets/` are sent to tessl for
> grading. Never run it on a skill containing anything confidential — client names, internal
> systems, private URLs. This is the only command in this repository that sends your content off
> your machine.

The review runs server-side against a workspace, so it needs a login and a workspace name. There
is no default workspace: the harness takes one from `--workspace` or `$TESSL_WORKSPACE`, and skips
(77) rather than guessing.

```bash
tessl login                                        # once
tessl workspace list                               # names your workspaces
export TESSL_WORKSPACE=<your-workspace>

# Score a plugin's skills on disk:
tessl review run quality ./plugins/postmortem --workspace "$TESSL_WORKSPACE"

# Or with a floor, via the harness (exit 0 pass · 1 below floor · 77 skipped):
node tests/test-tessl-quality-gate.mjs ./plugins/postmortem 90
```

The harness runs a free `tessl review list` preflight first, so a logged-out or misnamed-workspace
run skips before it submits (and pays for) anything. A quality review costs 10 credits.
`tessl org usage --json` reports what you have left. Publishing to the registry triggers a review
automatically and **free**, which is where the registry score comes from.

**A re-review after an edit needs `--force`.** The cache is not content-addressed: three skills
were re-reviewed here immediately after their `SKILL.md` bodies were rewritten and all three came
back reused, free, and scored identically to the old bundle. A result carrying
`metadata.reusedFromReviewRunId` measured nothing.

**One run is not a measurement.** Identical bytes on one rubric scored 87, 91 and 91, with
individual dimensions moving ±1. Treat a gap under about 5 points as noise, and confirm a low
dimension with a second run before changing anything.

**Scores live on each plugin's registry page**, not in this repository. A publish-time review is
free and puts the score there, but it produces no row in `tessl review list`, so a local record
could only be kept current by paying for a review per skill after every edit. There is no score
file here, and no prose in this repo restates a number.

Aim for 3/3 on every criterion. Two known scores are **deliberate** and should not be chased:
`conciseness` sometimes sits at 2 where restated discipline rules are load-bearing for
actionability, and `trigger_term_quality` is not meaningful for the doc-this pipeline workers —
they are dispatched by exact name, never by user phrasing, and adding trigger keywords to lift the
score would let them run outside their pipeline.

### Skill evals (optional)

`plugins/<name>/evals/<scenario>/` holds eval scenarios, inside the plugin root they grade: a
`task.md` (the only thing the agent sees), a `criteria.json` weighted rubric, and optionally
`resources/` and a `scenario.json` fixture declaration. `tessl eval run` solves each scenario
twice — once without the skill and once with it — and scores the difference, which is what the
skill is actually worth.

Scenarios are excluded from the published package by each plugin's `.tesslignore`, because a
review reads the whole bundle and would otherwise be marking its own answer key.

Writing and checking a scenario is **free and needs no account**:

```bash
tessl eval lint ./plugins/postmortem     # shape check, local
node tests/test-eval-scenarios.mjs       # runs in the default suite, no account required
```

Run that second one. `tessl eval lint` recognises a scenario only by the presence of `task.md` and
**silently skips** any directory without one, so a renamed or mistyped brief removes a scenario
from every future run while the linter still reports green. `tests/test-eval-scenarios.mjs` exists
to catch exactly that, and reproduces the fail-open as a canary so the guard is never quietly lost.

A scenario's `setup.sh` is auto-run if present. This repository does not author shell scripts, so
declare `scenario.json`'s `setup: ["node ..."]` instead.

*Running* an eval costs credits and is a maintainer step; contributing a scenario is welcome.
Because a plugin root is passed directly, the plugin is supplied as context automatically and no
`--context` flag is needed:

```bash
tessl eval run ./plugins/postmortem --wait
```

`CLAUDE.md` is the maintainer's architecture reference — plugin conventions, the full hook
table, and the reasoning behind the pipeline's design.

## License

MIT — see [LICENSE](LICENSE). The prebuilt `doc-this-viewer` bundle embeds Svelte and marked, both
MIT; their notices are in [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
