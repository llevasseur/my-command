---
type: spec
title: Subagent definitions
description: The nine agent definitions in agents/, one per shape of delegation, that every dispatch site names by subagent_type — so a delegate's role is stated once in a file rather than restated in each dispatch prompt.
tags: [process, commands, agents, install]
timestamp: 2026-08-22
updated: 2026-12-30
dirty: true
---

# Subagent definitions

## Summary

MyCommand dispatches subagents from thirteen sites across ten commands, and until
now every one of them took the **default agent**. Nothing named a type, so the
role each delegate was supposed to play had to be restated in the dispatch prompt
— once per site, in each site's own words, drifting per site. Measured on the
device this was written on: of 35 spawn records in `logs/sessions`, 30 read
`- agent: general-purpose` and 5 read `- agent: Explore`; no custom agent type
existed anywhere, and `subagent_type` appeared in no command file or shared
snippet.

`agents/` now holds one definition per **shape of delegation**, each declaring a
model, a tool list, and the role in full. Each dispatch site names one with
`subagent_type`. The dispatch prompt then carries **this run's specifics alone**
— the branch, the path, the doc, the idea — rather than a restatement of what the
delegate is.

## What counts as a shape

A definition is written per shape of delegation, **not per command**. Two
commands that delegate the same kind of work share one definition; that sharing is
the point, because it is the restatement across those two sites that used to
drift. Nine shapes cover the thirteen sites:

| Definition | Shape | Dispatched by |
|---|---|---|
| `mycommand-delegate` | Run one whole MyCommand workflow command end to end, on its own branch, in its own worktree | `/work`, `/manage`, `/improve`, `/observer` |
| `mycommand-finisher` | Finish a branch that already carries the work — `/clean` then `/pr`, one shared context, a worktree it does not own | `/task --sub` (and `/god` through it) |
| `mycommand-reviewer` | Review one PR independently and return findings only | `/review` (and `/god` through it) |
| `mycommand-doc-auditor` | Audit one document against the code it describes, or evaluate one for density | `/docs`, `/truncate` |
| `mycommand-griller` | A long-lived read-only adversarial interlocutor, one question per round | `/dev` |
| `mycommand-verifier` | A long-lived observer that runs the repo's app and reports whether a change is demonstrably true in it | `/verify`, `/task` Step 2.6 |
| `mycommand-ab-runner` | Run one version of a command, given as text, against a fixture worktree it does not own, publishing nothing | `/ab`, twice per trial |
| `mycommand-ab-judge` | Compare two outputs of one command blind and return a verdict with reasons | `/ab` |
| `mycommand-grader` | Grade one finished run against a frozen rubric, or check the claims in a draft report, quoting the transcript | `/observer`, `/god`, `/task`, `/manage`, `/work`, `/dev` |

`/god` needs no dispatch site of its own: it always adds `--sub` to the `/task`
invocation it makes, so its finisher dispatch happens inside `/task`, and it runs
`/review` in its own session, which dispatches the reviewer. The two are never the
same agent: the finisher has just worked on the branch, so it cannot review it.

## What a definition declares

Frontmatter carries `name`, `description`, `tools`, and `model`. Three of those
are decisions rather than boilerplate:

- **`name` must equal the filename.** `subagent_type` resolves the frontmatter
  name, while the installer places the file; a mismatch makes the dispatch name
  one thing and the device carry another.
- **`tools` is a capability boundary, not a hint.** `mycommand-reviewer` ships
  **without `Edit` or `Write`** — "report findings, never apply them" is the rule
  it is under, and omitting the tools is what makes that rule structural instead
  of advisory. `mycommand-griller` and `mycommand-doc-auditor` are read-only for
  the same reason. `mycommand-grader` has no `Bash` either, since a shell can write. `mycommand-verifier` is the one boundary that is not a tool
  omission: it needs `Write` for the evidence it leaves behind, so the rule it is
  under — write only under `$CLAUDE_JOB_DIR/tmp`, never inside the worktree — is
  stated in the definition rather than enforced by the tool list. `mycommand-delegate` takes `"*"`, because it runs a whole
  workflow command whose own file decides what it needs.
- **`model` is a tier, not a model name.** Two tiers exist — **strong** and
  **cheap** — and which one a definition takes follows from the shape of its work.
  The tier is the decision; the model name is what a runtime resolves it to. See
  [Which tier a definition takes](#which-tier-a-definition-takes) below.

## Which tier a definition takes

Three rules decide it, and they are about the work rather than the command:

- **Work that produces a commit takes the strong tier.** The code is the
  deliverable, and everything downstream is built on it.
- **Work that judges someone else's output takes the strong tier.** A review, a
  grill, and a claim-survival check are each worth exactly what the judgement
  behind them is worth.
- **Work that reshapes text under a rule takes the cheap tier.** The rule is
  already written; applying it is inventory rather than judgement.

Applied to the nine shapes: `mycommand-delegate` writes the implementation, and
`mycommand-reviewer`, `mycommand-griller` and `mycommand-verifier` judge, so all four take
strong — a verdict on whether a change is true in the running app is worth exactly what the
judgement behind it is worth, and a manufactured `green` is worse than no check.
`mycommand-doc-auditor` inventories claims against source, and `mycommand-finisher`
reshapes comments under `/clean`'s already-written rule and writes a description
from what is on the branch — its commit is that reshaping, not the work — so both
take cheap. `mycommand-ab-judge` and `mycommand-grader` judge, so they take strong. The user can pick
another model for one grading with `/observer --model`, which the dispatch passes on. `mycommand-ab-runner`
takes strong for a different reason: a trial measures a command as it normally runs,
on the session's own model, and a cheaper arm would measure the model instead of the
text.

## The tier table

Claude Code's agent frontmatter `model:` holds **exactly one value**, so the tier is
decided once per definition in this table. Codex does not read `agents/`. Its skills
start their own agents, and [Codex model families](#codex-model-families) says which
model each one gets.

| Definition | Tier | `model:` | Claude Code |
|---|---|---|---|
| `mycommand-delegate` | strong | `inherit` | opus |
| `mycommand-reviewer` | strong | `inherit` | opus |
| `mycommand-griller` | strong | `inherit` | opus |
| `mycommand-finisher` | cheap | `sonnet` | sonnet |
| `mycommand-verifier` | strong | `inherit` | opus |
| `mycommand-doc-auditor` | cheap | `sonnet` | sonnet |
| `mycommand-ab-runner` | strong | `inherit` | opus |
| `mycommand-ab-judge` | strong | `inherit` | opus |
| `mycommand-grader` | strong | `inherit` | opus |

The `model:` column is what the frontmatter carries, and **invariant 24 asserts
the two match** — so the table is load-bearing rather than a description of the
files beside it. `inherit` is how the strong tier is spelled on Claude Code: the
parent session already runs opus, so inheriting it costs no declaration and keeps
following the session if that changes.

Copilot CLI takes four of the definitions as custom agents, built at install time with
`model:` removed, so every tier resolves to the session's model there. See
[GitHub Copilot CLI install surface](copilot-surface.md).

## Codex model families

Codex has subagents. A session starts one with `spawn_agent`, which takes a `model`.
The Codex skills use that to run smaller jobs on cheaper GPT models, so a ChatGPT
allowance lasts longer while coding and review stay on the main thread's model. This is
the only table of which job uses which family:

| Job | Codex skills | Model |
|---|---|---|
| finisher | `$task` | newest Luna |
| verifier | `$task`, `$verify` | newest Terra |
| doc auditor | `$docs` | newest Luna |
| reviewer | `$review` | inherit |
| density evaluator | `$truncate` | inherit |
| claim checker | `$task`, `$god`, `$manage`, `$work` | inherit |
| workflow delegate | `$work`, `$manage`, `$improve` | inherit |
| griller | `$dev` | inherit |
| runners and judge | `$ab` | inherit |
| grader | `$observer` | inherit |

`inherit` means the agent runs on the main thread's model, and so does any job this table
does not list. The main thread itself does
the coding and the fixes. `$god`, `$work`, `$manage` and `$dev` name no family: they get
the finisher and the verifier through the `$task` runs they start.

**A `$task` that is itself a subagent needs room to nest.** `[agents] max_depth` in
`~/.codex/config.toml` limits how deep agents can start agents. When the limit is too low,
as it can be under `$work` or `$manage`, the job runs in the session that needed it, on that
session's model, and the report says so.

**The newest version wins, and no skill names a version.** The skill calls
`list_agent_models`, which lists the models `spawn_agent` can use now, and takes the
highest-numbered model of the family. A new release is picked up without an edit here.
Tested on Codex 0.180.0: with `gpt-6-luna` and `gpt-5.6-luna` both available, a skill that
said only "newest Luna" spawned `gpt-6-luna`, and the `turn_context` model in
`~/.codex/sessions` confirmed it. A small `$task` run without `--sub` then put its verifier
on `gpt-6.1-terra` and its finisher on `gpt-6-luna`, with the main thread on
`gpt-6.3-astra`. The `$docs` auditors have not had a live run yet.

**The fallback is the main thread's model.** When the family is not listed, or the spawn
refuses the model, the agent inherits, and the final report says so. The report also names
the model each agent ran on.

**The spawn inherits no turns.** The brief therefore carries the whole job, role included,
since Codex installs no definition to carry it.

Codex differs from Claude on purpose in two places:

- **The verifier runs on a smaller model.** Claude keeps it on the strong tier because it
  judges. On Codex the loop can run 12 rounds, and the allowance is the limit. Its verdict
  is advisory, and the main thread still decides what to repair.
- **`$task` always hands `$clean` and `$pr` to one finisher.** Claude does that only with
  `--sub`. On Codex the main thread is the expensive model, and a skill cannot change its own
  session's model, so a separate agent is the only way to run the pair on a cheaper one.

`$truncate` stays on the main thread's model because it judges whether each claim
survived the rewrite. The same holds for the density phase inside `$docs`.

The same skills install for opencode and Copilot CLI, where none of this applies. Each
skill limits the rule to Codex, and the Copilot build cuts it out.

`scripts/check-codex-models.mjs`, part of `check:commands`, compares this table with the
skills. It fails when a skill names another family for a job, leaves one out, routes a job
the table does not list, or names a model version. It compares family names only, so a new
model release does not break it.

## Overriding a tier at the dispatch site

A definition is written per **shape of delegation**, so one file can serve two
sites whose work sits in different tiers. The `Agent` tool's `model` parameter
takes precedence over frontmatter, which is where that difference belongs — never
a second near-duplicate definition.

`mycommand-doc-auditor` is the case. `/docs` inventories each doc's claims against
the code, which is the cheap tier the definition declares, so its dispatch names
no model. `/truncate` rewrites each doc for density under a bar that every claim
survives, and deciding whether a claim survived a rewrite is judgement — so it
overrides up to the strong tier at `src/commands/truncate.md`. Both sites read the
same file; only the one that departs from the tier says so.

## Where they are installed

A definition that never reaches the device makes a correctly named dispatch behave
exactly like an unnamed one — it falls back to the default agent and says nothing
about it. So all three Claude surfaces place them, each the way it already places
commands:

- **`scripts/install-personal.sh`** symlinks `agents/*.md` into
  `${CLAUDE_AGENTS_DIR:-~/.claude/agents}`, so `git pull` updates them like the
  commands beside them. An existing **real file** of the same name is skipped and
  reported rather than overwritten.
- **The npx wizard** (`src/my-command.ts`, `installAgents()`) **copies** them, on
  both the plugin and personal choices. Copies for the same reason `installHooks()`
  copies: npx runs from an ephemeral cache a symlink would dangle into. An
  existing symlink at the destination is left alone, so a wizard run on a dev
  install does not clobber the checkout link.
- **The plugin install** places nothing itself. Claude Code finds the plugin's
  `agents/` folder without being told, so `.claude-plugin/plugin.json` has no
  `agents` key. That key takes `.md` files only, and a folder path makes Claude
  Code reject the whole plugin, commands included. The plugin's copies load under
  its namespace, as `my-command:mycommand-reviewer`. The wizard's copies carry the
  short names the commands ask for, which is one reason the README gives the wizard
  as the way to install the plugin.

The Codex install places none of these files. They are Claude Code definitions, with
Claude's tool names and models, and Codex does not read them. Codex can start subagents,
so a Codex skill puts the role in the brief and picks the model from
[Codex model families](#codex-model-families).

## The gate

`scripts/check-commands.sh` invariant 20 holds the three parts together, because
any one of them alone is silent when it breaks. It asserts that every
`agents/*.md` declares all four frontmatter fields and a `name` matching its
filename; that every definition is named by at least one command; that each of the
dispatching commands still contains a `subagent_type`; that every
`subagent_type` a command names has a file; that both Claude install surfaces
still place them; and that the plugin manifest sets no `agents` folder path. PR CI
also runs `claude plugin validate`, which needs no login.

`scripts/check-doc-snippets.mjs` sweeps `agents/` alongside `src/commands` and
`src/shared`, so any fenced shell a definition grows is held to the same shape the
workflow gates accept.
