# AGENTS.md — MyCommand repo rules

Project-specific rules for agents working in this repo. Device-wide rules live in
`~/.claude/CLAUDE.md`; keep this file repo-specific.

## What this repo is

A paired bundle of Claude Code slash commands and Codex skills. A workflow is
agent instructions, not code: Claude sources live in `src/commands/<name>.md`
and Codex translations in `skills/<name>/SKILL.md`. `commands/` is the generated
namespaced Claude plugin copy. The `npx` wizard is `src/my-command.ts`.

A rule that belongs to more than one command lives once in `src/shared/<name>.md`
(no frontmatter) and is pulled in with `<!-- include: shared/<name>.md -->` for a
one-line snippet, or `<!-- include-block: shared/<name>.md -->` at column 0 for a
multi-line one. `scripts/expand-includes.mjs` expands both **in place** in
`src/commands/`: inline on the directive's own line so it survives inside a nested
bullet, block between its markers on lines of its own. `build-plugin.sh`
runs the expansion before copying, so no installer changes; `check-commands.sh`
runs it with `--check` first, so a hand-edit between the markers fails CI.
**Edit `src/shared/`, never the text between a directive and its closing marker.**

## Repository map

Read this instead of guessing a path. Every path below is real; nothing else is.

- `src/commands/<name>.md` — the Claude command sources. **`src/commands/shared/` does not
  exist**; shared snippets live one level up in `src/shared/<name>.md`, a flat directory of
  snippet files with no frontmatter and no subdirectories.
- `commands/<name>.md` — generated, namespaced plugin copies. Never hand-edited.
- `skills/<name>/SKILL.md` — the Codex translation of each command, one directory per command.
- `src/my-command.ts` — the `npx` install wizard. `src/toolkit/cli.mjs` is the
  `my-command-tools` CLI, `src/toolkit/verbs/<verb>.mjs` its verbs, and
  `src/toolkit/bin/my-command-tools` the shim that lands on PATH.
- `src/copilot/` — the GitHub Copilot CLI surface: `patch.mjs` builds its skills from
  `skills/` and its custom agents from `agents/` at install time, `host-notes.md` is
  appended to every skill, and `t3-host.md` to each skill whose Claude command points at the
  `t3-host` section. Never hand-write a Copilot copy. When a Codex skill edit breaks
  `node scripts/build-copilot.mjs --check`, fix the patch. See
  [`docs/specs/copilot-surface.md`](docs/specs/copilot-surface.md).
- `src/hooks/` — the workflow gates the harness runs: `pre-tool-use.mjs`, `stop.mjs`,
  their shared `lib/`, the `settings-fragment.json` that registers them, and
  `install-hooks.mjs` which merges that fragment into the device `settings.json`.
  Two install surfaces arm them, and the gates do nothing until one of them runs:
  `install-personal.sh` symlinks the directory into the clone so `git pull` updates the
  gates, and the npx wizard's `installHooks()` copies it to the device — a symlink into
  npx's cache directory would dangle the moment the wizard exits. Both then run the same
  merge. `MY_COMMAND_HOOKS=0` silences all of them. See
  [`docs/specs/workflow-gates.md`](docs/specs/workflow-gates.md) — **a gate must fail
  open and must never refuse the same subject twice**, and both properties are gated by
  `check-commands.sh`.
- `agents/<name>.md` — the subagent definitions, one per **shape of delegation** rather than
  one per command, each declaring a model, a tool list, and the role in full. Every dispatch
  site names one with `subagent_type`, so a dispatch prompt carries that run's specifics and
  not a restatement of the role. A definition's frontmatter `name` must match its filename,
  and its `tools` list is a capability boundary — `mycommand-reviewer` ships without `Edit`
  or `Write` on purpose. Its `model` is a **tier** rather than a model name: work that
  produces a commit or judges someone else's output takes the strong tier, work that
  reshapes text under a rule takes the cheap one. The tier table in the spec is the single
  source of truth and the gate holds each definition's frontmatter to it; a site whose work
  sits in the other tier overrides with the `Agent` tool's `model` parameter rather than
  forking the definition, which is what `/truncate` does to the auditor `/docs` shares with
  it. Three surfaces place them: `install-personal.sh` symlinks them, the
  npx wizard's `installAgents()` copies them on both Claude choices, and the plugin carries
  the folder, which Claude Code finds by itself. Never put an `agents` folder path in
  `.claude-plugin/plugin.json`, because Claude Code then rejects the whole plugin. Codex installs none, because it
  does not read them: a Codex skill that starts an agent writes the role in the brief and names a
  GPT model family, never a version. The spec's *Codex model families* table decides the family,
  and `scripts/check-codex-models.mjs` holds the skills to it. Invariant 20 gates the rest; see
  [`docs/specs/subagent-definitions.md`](docs/specs/subagent-definitions.md).
- `scripts/` — `build-plugin.sh` (regenerates `commands/`), `expand-includes.mjs` (expands
  `src/shared/` snippets in place; `--check` reports drift), `check-commands.sh` (the
  invariant gate), `install-codex-personal.sh`, `bootstrap-worktree.sh` (installs deps and
  builds `dist/` in a fresh worktree; `/task` Step 1.5 runs it).
- `docs/` — an okq bundle: `docs/features/<name>.md` per command, plus `docs/specs/`.
- Tests sit beside their subject: `scripts/*.test.mjs`, `src/toolkit/**/*.test.mjs`, and
  `src/hooks/**/*.test.mjs`, all run by `pnpm test`. There is no top-level `test/`.

The shared snippets a new command usually needs: `shared/closing-turn.md` (the outcome
contract, todo anchor included, required in every command by invariant 6),
`shared/batched-discovery.md` (the batched read-only discovery pass, required in every command
that sweeps files before acting — invariant 8), `shared/merge-command-forms.md` (the working
`gh pr merge` and `git -C <path>` forms, required in every command that merges — invariant 9),
`shared/rewrite-toward.md` (the density vocabulary rules — invariant 7), and
`shared/step-marker.md` (the `STEP <n>/<N>` marker a run writes as it enters each step,
required in every command by invariant 15 — see
[`docs/specs/run-markers.md`](docs/specs/run-markers.md)).

## Adding or changing a command — non-negotiable checklist

Follow **[`docs/specs/adding-a-command.md`](docs/specs/adding-a-command.md)** in full. The
steps that are easy to forget, and what happens if you do:

1. **Regenerate `commands/`** — run `./scripts/build-plugin.sh` after any `src/commands/`
   edit. Never hand-edit `commands/`; it is overwritten.
2. **Maintain the Codex skill** — every `src/commands/<name>.md` needs a
   Codex-native `skills/<name>/SKILL.md`. Translate workflow semantics; do not
   copy Claude-only tool names, invocation syntax, or paths. **Other repositories
   vendor their own copy** of that file at `<repo>/.agents/skills/<name>/SKILL.md`,
   and that copy — not this one — is what loads there, because their
   `.claude/skills/<name>` symlinks into it. Nothing in this repo's CI can see a
   copy in another repository, so a skill change a vendoring repo depends on is
   resynced by hand:
   [`docs/specs/vendored-skill-copies.md`](docs/specs/vendored-skill-copies.md)
   carries the drift check and the recipe.
3. **Write the feature doc** — `docs/features/<name>.md`. A command without one is
   incomplete.
4. **The wizard needs NO manual list edit.** `src/my-command.ts` enumerates both
   `src/commands/*.md` and `skills/*/SKILL.md`; just verify the workflow appears.
5. **README + CHANGELOG** — add the workflow to both README tables and a CHANGELOG entry.

## The gate that catches a missed step

Run before you commit, and expect it in PR CI:

```bash
pnpm run check:commands   # or ./scripts/check-commands.sh
```

It fails unless: `src/commands/` is in sync with `src/shared/`, `commands/` is
byte-in-sync with `src/commands/`, every command has a
feature doc, generated Claude command, and Codex-native skill, every command carries
the closing-turn anchor and its terminal step (and every skill mirrors both), every
file-sweeping command carries the batched-discovery step, every merging command carries the
merge command forms, every command carries the step marker rules and the closing turn still
states the return marker, and the wizard still globs both source directories. This is why the wizard "auto-updates" is safe to rely
on—if someone replaces a glob with a hardcoded list, the check fails. The `commands` job in
`.github/workflows/ci-pr.yml` blocks the PR on it.

It also runs `scripts/lint-commands.mjs` (`pnpm lint:commands`) over the files that install,
`commands/*.md` and `agents/*.md`, and fails on: a link or path that resolves only in this repo
(a relative link out of the directory, `src/toolkit|hooks|shared/…`, a named spec, an ADR file
path; cite ADRs as "ADR 0011"); history wording ("used to", "now refuses", "recorded runs");
and more than 5 uppercase MUST/NEVER/CRITICAL in one file. Fix a hit in `src/commands/` or
`src/shared/`, then run `./scripts/build-plugin.sh`.

It also runs `scripts/build-guide.mjs --check` (`pnpm check:guide`), which fails when a command
is missing from `NAV` in `docs/guide/curated.js`, has no walkthrough at
`docs/guide/walkthroughs/<name>.html`, or `docs/guide/commands.generated.js` is stale. Fix it
by adding the command to `NAV`, building the walkthrough with `/artifact --template command-run
--out docs/guide/walkthroughs/<name>.html <name>`, and running `node scripts/build-guide.mjs`.

**The walkthrough player has one source**, the skeleton in `src/references/artifact.md`.
`node scripts/build-guide.mjs` copies its `<style>` and player into every walkthrough, so fix the
player there, never in a walkthrough; `skills/artifact/references/player.md` is a byte copy of it.
The guide holds 60 fps by moving things with `transform` and `opacity` only, and `check:guide`
fails on SMIL `<animate…>`, anime.js, `transition: all`, a transition on a layout property, or
`@keyframes` that animate anything else (`scripts/guide-player.mjs`).

**A command's four files are linked:** `src/commands/<name>.md`, `skills/<name>/SKILL.md`,
`docs/features/<name>.md` and `docs/guide/walkthroughs/<name>.html`. `docs/guide/links.json`
holds a hash of each, and `check:guide` fails when any one changes until the other three are
brought in line and `node scripts/build-guide.mjs --stamp <name>` records them. It also fails
when a walkthrough quotes an excerpt line or marker its command no longer has, or shows a
`STEP n/N` the command lacks; `node scripts/build-guide.mjs` repairs claim line numbers itself.
See *Four files, one link* in
[`docs/specs/adding-a-command.md`](docs/specs/adding-a-command.md).

**Every toolkit verb and every agent has a generated guide page.** `node scripts/build-guide.mjs`
writes them from each verb's `usage` and opening comment and each `agents/*.md` frontmatter
into `docs/guide/reference.generated.js`. `check:guide` fails when that file is stale, or when a
verb or agent is missing from the Tools or Agents group of `NAV`. A walkthrough box links to the
page its `kind` and label name, through a `node-links` block the build writes; never write that
block by hand. A verb with a walkthrough at `docs/guide/walkthroughs/tools/<verb>.html` is
linked to its source under the name `tools/<verb>`. When that verb changes, bring the
walkthrough in line and run `node scripts/build-guide.mjs --stamp tools/<verb>`.

Docs also validate: `okq --bundle docs validate` (and `okq --bundle docs index` to refresh
the generated `docs/**/index.md` after adding a feature doc).

## Verify before claiming done

- `./scripts/check-commands.sh` — command invariants.
- `pnpm run check` (Biome), `pnpm typecheck`, `pnpm build` — for any `src/my-command.ts`
  change.
- `okq --bundle docs validate` — for any `docs/` change.
