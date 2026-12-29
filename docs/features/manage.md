---
type: feature
title: manage
description: Orchestrate one multi-part goal across existing commands — decompose it into units, assign a branch to each, delegate every unit to its own subagent in waves that cannot collide, and synthesize one report.
tags: [command, workflow, agents]
timestamp: 2026-08-11
updated: 2026-12-29
dirty: true
---

# manage

## Summary

One goal, several separable pieces, and every piece already has a command that
knows how to do it. `manage` is the layer that decides **which** commands, on
**which** branches, in **which** order — and then gets out of the way.

It owns planning, routing, dependency ordering, batching, failure handling, and
the closing synthesis. It owns **none of the implementation**. [task](task.md)
already owns branch → worktree → implement → verify → [clean](clean.md) →
[pr](pr.md) → teardown, and [god](god.md) adds the merge last mile on top. So
`manage` **never branches, commits, opens a PR, merges, or tears down a
worktree**: doing any of it would put two owners on one branch, and the delegate
is the one holding the worktree.

**Its unit of delegation is one invocation of one existing command, and nothing
smaller.** "Have a subagent edit these three files" is not a unit — that subagent
would have no branch, no verification, and no PR, which is the whole thing `/task`
exists to provide.

Its relationship to [work](work.md) is worth stating, because the two look alike:
`work` builds from a **ledger of signed-off ideas** and its scheduling serves that
ledger. `manage` takes a **goal typed at it now** and has no ledger, no claim
protocol, and nothing to mark afterwards.

## Flags / Parameters

| Flag | Default | Meaning |
| --- | --- | --- |
| `--delegate <cmd>` / `-D` | `task` | Which command each unit is handed to: `task`, `god`, `fb`, `work`, or `work:god`. An `fb` unit runs on an **existing** branch named by the goal; a `work` unit is planned around an **area** and cuts no branch of its own; `work:god` puts every downstream run inside it in god command mode — see below. |
| `--parallel <n>` / `-p` | `3` | Units in flight at once. **Hard cap 8**; a larger value is clamped and the clamp is reported. |
| `--sequential` | off | One unit at a time regardless of independence. Overrides `--parallel`. |
| `--dry-run` / `-n` | off | Print the routing plan and spawn nothing — no task list, no subagent, no branch. Every unit's invocation, cut point, merge target, and forwarded flags are in the print. |
| `--mesh` | off | Opt into peer-to-peer messaging between the workers. |
| `--add <list>` / `-a` | — | Forwarded to every `task`, `god`, and `work` unit, in the same shape [god](god.md) forwards it. |
| `--here` / `-h` | off | Forwarded. Also forces `--sequential` and collapses the branch plan — see below. |
| `--base <branch>` | `defaultBranch` | The **root** base of the branch plan — the **cut point**. Reaches the units that wait on nothing; a stacked unit keeps its own base. |
| `--into <branch>` | `defaultBranch` | The **merge target** every `god` unit's PR merges into, and — under `work:god` — forwarded to `/work`, which passes it to each `/god` it dispatches. **Uniform across all units and never inherited down a stack** — see below. Owned here, not forwarded from `/task`, which does not document it; dropped and reported for a `task`, `fb`, or plain `work` unit. |
| `--draft` / `-d` | off | Forwarded to `task` and `work` units. With `--delegate god` **or `work:god`** it is a **stop** — a draft cannot merge. |
| `--sub` / `-s` | off | Forwarded. `god` adds it anyway, so it is redundant there rather than dropped; a `work` unit drops it, since it spawns its own subagent per idea. |

Anything not a recognized flag is the goal. Anything `/task` recognizes and this
command does not own is forwarded rather than reinterpreted — read
[task](task.md)'s own flag list rather than this table for what each one means.

**`--delegate task` is the default for a specific reason.** `/task` stops at an
open PR and leaves a human the merge; `/god` merges without asking. This command
**multiplies whatever it delegates**, and eight unattended merges out of one
invocation is a different risk from one — so `--delegate god` has to be typed.

**`fb` is the one delegate that cannot cut a branch.** [fb](fb.md) applies
feedback to the branch it is already on, or with `--target <branch>` to one that
**already exists**. So an `fb` unit's branch is named by the goal rather than by
the plan, and the unit is dispatched as `/fb --target <that existing branch>`.
Handing `/fb` a `<type>/<kebab-summary>` this run invented gets either a branch
that does not exist or — with no target at all — the orchestrator's own branch,
which is the collision the wave batching exists to prevent. A goal that cannot
name an existing branch for an `fb` unit is a **stop**, not a new branch. `/fb`
documents `--target` alone, so **no forwarded flag survives an `fb` unit** — each
one is dropped and reported as dropped in the plan.

**`work` cuts no branch either — for the opposite reason: it cuts many.**
[work](work.md) claims each accepted idea under the branch name it is about to
cut and then dispatches its own downstream run per idea, so branch naming lives
*inside* the unit. A `work` unit is therefore planned around **one area** rather
than one branch, and its file scope is not knowable when the plan is printed.
**`work:god` puts every one of those downstream runs in god command mode**
(`/work --delegate god`) — areas × ideas merged unattended out of one
invocation — so like `--delegate god` it must be typed and is never inherited.

### The `work on` form

**`/manage work on <area 1>[, <area 2>, ...]` selects the `work` delegate and
takes the comma-separated list as the areas** — one unit per area, one
`/work --area <area>` each, dispatched in the ordinary waves.
`--delegate work` with a goal naming areas means the same thing; typed together
they do not conflict.

- **The area is the unit and the lane.** Each idea is filed under exactly one
  area, so two units select disjoint idea sets. Never compose `--idea` here —
  picking ideas is `/work`'s job.
- **A `work` unit's file scope is undetermined at plan time**, so the batching
  cannot prove two areas disjoint. Every idea still lands in its own `/task`
  worktree, so the failure mode is two PRs to reconcile rather than one corrupted
  branch — the plan says so, and `--sequential` is the escape hatch.
- **`--parallel` bounds units in flight, not ideas per unit**, and `/work`'s own
  `--max` does not cap an area-selected unit.
- **An area that does not exist is `/work`'s stop**, recorded as one failed unit.

### Forwarded flags

A forwarded flag is typed **once, on the `/manage` invocation**, and lands in every
unit's own run rather than in this one. That is what separates it from a constraint
written into the goal: the goal is prose the planner reads and can honour loosely,
while a forwarded flag is composed into the unit's invocation at dispatch and
printed in the plan before anything spawns. **A behaviour `/task` already has a
flag for is asked for with that flag, not described in the goal text** — a
description leaves nothing to check the plan against.

**A delegate is never handed a flag it does not accept.** Each forwarded flag is
compared against the resolved delegate's own Flags section, and one that delegate
does not document is **dropped from that unit's invocation and reported as dropped**
— per unit, per flag, naming the delegate. It is never passed anyway (a delegate
does not error on an unknown flag, it reads it as criteria, so `-d` becomes a word
in the request) and never re-expressed as a sentence in the criteria (which
reintroduces the prose constraint the flag replaced, hidden inside text that reads
like scope). `task` drops only `--into`, which `/task` does not document because it
stops at an open PR and merges nothing; `god` drops nothing but treats `--sub` as
redundant and turns `--draft` into a **stop before planning**, since a draft cannot
merge and dispatching it would be one stop per unit; `fb` drops the whole set.

**`--base <branch>` sets the root of the branch plan, and only the root.** It
replaces the `defaultBranch` that unit branches are otherwise named against, and it
reaches the units at the **root of the dependency graph** — the ones waiting on
nothing. **A stacked unit keeps the base the wave batching gave it: the branch of
the unit it depends on, never `main` and never this root base.** Cutting a stacked
unit from the root instead would leave it without the interface it consumes and buy
a conflict at merge time, which is the failure stacking exists to avoid. So a root
base moves where the plan starts without collapsing the per-unit bases, and the
plan prints every unit's base so a root one and an inherited one are told apart
before anything spawns.

**That inheritance is for the delegates that do not merge. Under `--delegate god`
a stacked unit is cut from the run's merge target instead**, because [god](god.md)
merges each unit's PR and then deletes its remote branch — and waves run in order,
so the branch a stacked unit would inherit is already deleted **before that unit is
dispatched**, not merely before it merges. Cutting from it would name a branch that
no longer exists, and nothing is lost by cutting from the merge target: the
dependency's PR merged into it, so the interface the stacked unit consumes is
already there, which is the only thing the inheritance was ever for.

**`--into <branch>` is uniform across every unit and is never inherited down a
stack.** `--base` and `--into` look like a pair and behave nothing alike: every
`god` unit carries the **same** `--into` — the one typed on the `/manage`
invocation — whether it waits on nothing or is stacked three deep, and a stacked
unit does **not** merge into the branch it was cut from. Three reasons, the third
deciding it:

- [god](god.md) defines the two as independent — `--base` is the cut point,
  `--into` the merge target, and `--into` is never inherited from `--base`.
  Inheriting it here *because* `--base` inherits would re-couple, one level up,
  exactly what that flag separates.
- `--base` inherits for a reason that is only about the **cut point**: a stacked
  unit must be cut from the branch carrying the interface it consumes or it cannot
  build against it. The merge target has no equivalent need — the stacked unit
  already holds its dependency's commits by having been cut from them.
- Under `--delegate god`, the only delegate that takes `--into`, **the branch a
  stacked unit would inherit is already gone.** Waves run in order, and `/god`
  merges each unit's PR and then deletes its remote branch — so by the time a
  stacked unit reaches its own merge step, the unit it depends on has merged and
  its branch is deleted. An inherited `--into` would name a branch that no longer
  exists; the run's single merge target is the only one guaranteed to still be
  there.

So the plan shows **cut points fanning out down the stack while merge targets all
read the same**. Two units with different merge targets is a planning bug, not a
stack.

**`--here` forces `--sequential` and collapses the branch plan.** What makes
concurrency safe at all is that `/task` cuts a fresh worktree per run, so two units
are two working trees; `--here` removes exactly that. Units go out one at a time
regardless of independence, no per-unit branch is planned, and the run yields **one**
branch and one PR rather than one per unit — stated in the plan and in the report.
`--base` is ignored alongside it; **`--into` is not**, since the run still merges
under `--delegate god` and that one branch and one PR still need a merge target.

## Behavior

**Planning decides five facts per unit, before anything is spawned:** the command
invocation with its surviving forwarded flags, the branch and the base it is cut
from, the files it touches, what it depends on, and the model it runs on.

**A unit's model comes from the goal or the target repo's written guidance, never
from the planner's judgement.** A repo whose `AGENTS.md` says frontend design runs
on `fable` gets its UI units dispatched with `model: "fable"` on their `Agent` call,
which takes precedence over the `mycommand-delegate` definition's tier. A unit
nothing assigns a model to omits the parameter. The plan prints each unit's model,
or `inherit`, with the source that assigned it, so the choice is checkable before
anything spawns.

**The printed plan names the cut point and the merge target as two separate
fields**, never one "base". They are the two things a reader most needs told apart
before a subagent exists — and the words for them are otherwise interchangeable,
which is the whole reason the plan is printed at all. A `god` unit prints the run's
`--into`, or the default branch when none was typed; a `task` or `fb` unit prints no
merge target and shows `--into` among its drops.

**Every parallel unit gets its own branch and its own worktree** — a new one for
`task` and `god`, an existing one for `fb`. Two `/task` runs
sharing a branch is a corrupted run — the second one's commits land on top of the
first one's half-finished tree and neither PR describes what it contains. The plan
therefore assigns branch names **up front** and passes them into the delegates,
rather than letting two delegates independently derive the same
`<type>/<kebab-summary>` from similar criteria.

**Three to eight units.** Below three there is nothing to orchestrate and the goal
should go straight to the delegate. Above eight the plan stops being holdable — the
failure is not the spawning, it is that nothing left in the run can still say what
the whole thing was for — so a larger decomposition is planned in full and
dispatched in **successive waves**.

**Two things, and only two, make one unit wait for another:**

- **File-scope overlap.** Sequenced **however independent the units look**, because
  two branches editing one file buy a conflict per unit, paid later by a human at
  merge time. This is why "what files does this unit touch" is a planning field
  rather than a note. A clean textual merge is never evidence of independence.
- **A stated dependency** — unit B needs the interface, migration, or command unit
  A introduces.

Everything else goes out **together**, as multiple `Agent` calls in a single
assistant turn. **Dispatching independent units one after another is the specific
failure this command exists to prevent**: it is the shape a run falls into by
default, because each unit reads as the natural next thing to do, and it turns a
wave into a queue while reporting success either way.

On GitHub Copilot CLI a wave is one `task` call per unit in a single turn, in the
tool's background mode where offered. **Inside T3 Code it stays in the foreground**:
a background unit there can have every shell call denied with "no permission response
path was available", while foreground calls issued in one turn still run in parallel.
Outside T3, a unit that hits that denial is reported as a host-permission limitation
and retried once in the foreground. See
[Copilot CLI under T3 Code](../specs/t3-host.md#copilot-cli-under-t3-code).

Every unit in a wave carries an explicit **lane** — the paths it owns and the paths
it must not touch — because a subagent cannot see its siblings' plans.

### The workspace is made at the dispatch site

A unit dispatched with the repo root as its cwd has to make its own worktree, and
`EnterWorktree` is refused there — the root already holds the default branch. That
refusal is not something the worker can learn its way out of: siblings in a wave are
dispatched in one turn and run at the same moment, so one hitting it teaches the
others nothing and the whole wave hits it. Five recorded sessions across two repos
did, three of them the concurrent siblings of a single `manage` wave. So `manage`
runs `worktree begin` itself, per unit, before the `Agent` call, and passes the path
it reports as `--worktree <path>` — plus one literal line in the prompt telling the
unit to use absolute paths beneath it and create no worktree. Teardown stays here
too: the unit reports the path as still standing and `manage` removes it after the
wave. An `fb` unit adds `--existing`, its branch being one that already exists.

`work` is the exception, because it cannot be otherwise: no branch is known until
`/work` reads the ledger, so there is nothing to cut a worktree from at this step.
That unit becomes a dispatch site itself and makes each workspace at its own
downstream dispatch, under the same rule.

### Star topology, not mesh

Workers talk to the orchestrator and to nothing else. Peer messaging between
agents costs roughly **2.4x–2.7x** the tokens of the equivalent Task-tool fan-out
— about **150K vs 400K** for a three-agent review, **500K vs 1.2M** for an
eight-agent feature — because every worker pays to read every other worker's
traffic. That price earns itself only when workers must negotiate a cross-cutting
concern mid-flight, and `manage`'s workers have nothing to negotiate: each runs a
self-contained command on its own branch in its own worktree, and the concern they
would negotiate was already resolved into lanes at planning time. `--mesh` is the
named escape hatch for the case where a human knows better.

### Delegate prompts stay minimal

Each delegate is a command already self-contained through its own file, which the
subagent loads on invocation. The prompt passes the invocation, the unit's
criteria, its branch, and its lane — and stops. Restating the whole plan into every
subagent prompt puts a second set of instructions in front of the command's own,
competes with them for attention, and makes completion **less** reliable.

### State lives in the harness task list

One `TaskCreate` per unit, then `TaskUpdate --addBlockedBy` to link dependencies
**after** every task exists, since a link needs both ids. The task list is live
session state that survives a compaction; the prompt is not — so once the run is
summarized, that list is the only surviving record of what was dispatched and what
is still owed. Same reasoning as the closing-turn anchor, reusing the same store:
`manage` builds **no second task store, no progress file, and no status
dashboard**.

### Dependencies as Jira links

Once a wave has landed, `manage` records that wave's edges as `Blocks` links by calling
[ticket](ticket.md)'s `link` verb itself — **after dispatch, not in the plan**, and **not**
through the units' `--add` lists, where `/ticket` runs adopt-only and cannot see a
sibling unit at all.

The condition is narrow and deliberately so: **only an edge whose two units both carry
an issue key can be linked**, which means the goal named those keys. `manage` mints
branch names from unit summaries and never mints a key, so an edge between two keyless
units has nothing to link and is skipped in silence rather than reported as a failure.
No edge is invented, and a failed link never stops a wave.

### Checks run beside the waves

Every unit gets `--defer-checks`, so it returns once its PR is open or merged, with its claims and
its deploy not checked yet. `manage` sends a fresh `mycommand-grader` for each unit in the same turn
as the next wave, and reads each deploy once before a wave. A dependent unit needs the merge, not the
checks, so no wave waits.

When a check shows that a unit's code is wrong, or its deploy fails, `manage` holds only the units
that depend on it and have not started. It dispatches one fix unit, which reproduces the problem
first. The merged fix goes into each open dependent branch through [mc](mc.md), and then the held
units start. When the broken unit's PR is still open, the fix goes on its branch and the held units
are cut from there. A claim that is only unsupported holds nothing and is corrected in the report. The
rules are in [Checking a run's claims and deploy](../specs/run-checks.md).

### Error isolation, and a bounded replan

A failed unit must not cancel its siblings or end the run. The failure is recorded
**with its cause**; **at most one retry** is spent, and only when the cause is
something a retry can change; everything else carries forward. **Four successes and
one stated failure is a good outcome; dying on the first failure is not** — the
siblings' work is already done and gets thrown away for nothing.

**The replanning loop is bounded at one round.** A unit whose retry fails is
reported as failed and the run moves on: not decomposed again, not rerouted to
another delegate, not replanned around. An orchestrator that replans until
everything succeeds does not terminate, and the second replan is where a run stops
being able to say what it did.

### Synthesis is mandatory

**A subagent's report is never visible to the user and is never the run's
outcome** — and that matters more here than anywhere, because the whole run is
subagents. The closing turn names, per unit: the command that ran with the forwarded
flags it carried, the branch and the base it was cut from when that was not the
run's root base, the PR number or URL, the verify verdict with its tier, the claims
checked and corrected, the deploy, any fix, and the outcome, `held` with its reason included. Then one line for the run: how many units, how many landed, what is left
for a human, **every unit that merged with a red verify verdict** (verify is
advisory and `/god` merges on green CI alone, so these are the PRs to review
first), and **every forwarded
flag that was dropped, with the units it was dropped for**, since a flag typed on
the invocation and silently missing from a unit's run is indistinguishable, in a
report of outcomes alone, from one that was honoured.

**The branches are never batch-merged onto `main`.** If the run was meant to land
as one thing, the unit branches merge onto an **integration branch**, get verified
there, and one PR opens from it.

## Related

- Command source: `src/commands/manage.md`
- Delegates to: [task](task.md) by default, or [god](god.md) / [fb](fb.md) with
  `--delegate`
- Compare: [work](work.md), which schedules the same way but builds from the
  signed-off ideas ledger rather than from a goal typed at it
- Spec: [Adding a command](../specs/adding-a-command.md)
