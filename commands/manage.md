---
description: Orchestrate one multi-part goal across existing commands — decompose it into units, assign a branch to each, and delegate every unit to its own subagent in waves that cannot collide
argument-hint: "[--delegate|-D task|god|fb|work|work:god] [--parallel|-p <n>] [--sequential] [--dry-run|-n] [--mesh] [--here|-h] [--base <branch>] [--into <branch>] [--draft|-d] [--sub|-s] [--add|-a <command + prompt>[, <command + prompt>]] <goal> | work on <area>[, <area>...]"
---

Take one multi-part goal, decompose it into units, and delegate each unit to an existing MyCommand command in its own subagent: in parallel where units are independent, in sequence where they are not.

This command owns planning, routing, dependency ordering, batching, failure handling, and synthesis. **It never branches, commits, opens a PR, merges, or tears down a worktree**; the delegate holds the worktree, and two owners corrupt a branch. Its unit of delegation is one invocation of one existing command, never "edit these three files".

Your input is the text in the `<command-args>` block above. Parse leading flags off the front; everything else is the **goal**.

<!-- include-block: shared/step-marker.md -->
**Open the first message of each step with `STEP <n>/<N>`.** Copy `<n>` from the `## Step` heading as written (`1.5` stays `1.5`, and `0` stays `0`). `<N>` is the number of `## Step` headings in this command. A command with no `## Step` headings writes no marker.
Every step you enter gets its marker, a fractional one such as `2.5` included. Write it once per entry, including a re-entry after a correction, and still name the step in prose.
<!-- /include-block -->

Inside T3 Code (this session can call `mcp__t3-code__*` tools), run `my-command-tools section t3-host` before the first step and follow it alongside this command.

## Flags

- `--delegate <command>` / `-D <command>` — `task` (default: it stops at an open PR and leaves the merge to a human), `god`, `fb`, `work`, or `work:god`. `god` and `work:god` merge without asking, so they must be typed, never inherited.
  - **`fb` cannot cut a branch.** An `fb` unit runs `/my-command:fb --target <existing branch>` on a branch the goal names. A goal that cannot name one for an `fb` unit is a stop, not a new branch.
  - **`work` cuts one branch per idea itself**, so a `work` unit is planned around one area (see `work on`). `work:god` runs `/my-command:work --delegate god`, merging every idea's PR: areas × ideas.
- `--parallel <n>` / `-p <n>` — units in flight at once. Default `3`, cap `8` (a larger value is clamped and the clamp reported).
- `--sequential` — one unit at a time. Overrides `--parallel`.
- `--dry-run` / `-n` — print the Step 3 plan and spawn nothing: no task list, subagent, or branch.
- `--mesh` — peer messaging between workers. Off by default; see Step 4.
- `--add <list>` / `-a <list>` — forwarded to every `task`, `god`, and `work` unit, in `/my-command:god`'s `<command> <prompt>` shape.
- `--into <branch>` — the merge target for every merging unit, forwarded verbatim. `/my-command:task` does not take it, so it is dropped for `task`, `fb`, and plain `work` units; `work:god` forwards it through `/my-command:work` to each `/my-command:god`. Without it `/my-command:god` merges into the default branch.
- Other flags `/my-command:task` recognizes (`--here`/`-h`, `--base <branch>`, `--draft`/`-d`, `--sub`/`-s`, `--add`/`-a`, and any in its Flags section) are forwarded to every `task`, `god`, and `work` unit, subject to the rules below.
- Anything else is part of the goal.

### The `work on` form

`/my-command:manage work on <area 1>[, <area 2>, ...]` selects the `work` delegate, one unit per area, each `/my-command:work --area <area>`. `--delegate work` with a goal naming areas means the same.

- The area is both the unit and its lane: every idea sits in one area, so units select disjoint ideas, and `/my-command:work`'s claim is the backstop. Never compose `--idea` into a `work` unit.
- A `work` unit's file scope is unknown until `/my-command:work` reads the ledger, so it cannot be sequenced on overlap. Overlapping areas yield two PRs to reconcile, not a corrupted branch. Say so in the plan; use `--sequential` for adjacent areas.
- `--parallel` bounds units, not ideas per unit; `/my-command:work`'s `--max` does not cap a unit either, since `--area` is an explicit selector.
- An unknown area is `/my-command:work`'s stop. Step 5 records it as one failed unit.

### Forwarded flags

A behaviour a delegate has a flag for is asked for with that flag, never described in the goal: a flag is composed into the invocation and printed in the plan, a sentence is not checkable.

**Never hand a delegate a flag it does not document.** Compare the forwarded set against the resolved delegate's own Flags section, and for each undocumented flag drop it from that unit and report the drop (per unit, per flag, naming the delegate). Never pass it anyway (it would be read as criteria) and never restate it in the criteria.

- **`task`** — everything except `--into` (it merges nothing). A dropped `--into` here suggests `--delegate god` was meant.
- **`god`** — `--here`, `--base`, `--into`, `--add`. `--sub` is accepted and redundant. **`--draft` with `god` is a Step 1 stop:** `/my-command:god` rejects it. Suggest `--delegate task -d`.
- **`fb`** — only `--target`, filled from the goal. Every forwarded flag is dropped and listed.
- **`work` / `work:god`** — `--here`, `--base`, `--draft`, `--add`, plus the planned `--area`. `--sub` is dropped. `--into` is dropped for `work` and kept for `work:god`. **`--draft` with `work:god` is a Step 1 stop**, as with `god`; suggest a plain `work` unit.

**`--base` sets only the root of the branch plan:** the base for units that wait on nothing. A stacked unit is cut from the branch of the unit it depends on, so it has the interface it consumes. Under `--delegate god` a stacked unit is cut from the run's merge target instead, because `/my-command:god` merges and deletes the dependency's branch before the stacked unit is dispatched, and the merge target already carries the dependency.

**`--into` is uniform and never inherited down a stack.** Every `god` unit carries the run's one `--into`. `/my-command:god` keeps cut point and merge target independent, a stacked unit already holds its dependency's commits, and by its merge step the dependency's branch is deleted. Cut points fan out; merge targets all match. Two units showing different merge targets is a planning bug.

**`--here` forces `--sequential` and collapses the branch plan:** every unit runs in one checkout on one branch, yielding one branch and one PR; say so in the plan and the report. `--base` is ignored with it; `--into` still applies.

## Step 1 — Read the goal and settle the preconditions

Ask with `AskUserQuestion` only at a true branch point: an irreversible action the goal does not authorize, or a requirement genuinely missing.

1. `my-command-tools state` for `branch`, `defaultBranch`, `root`, and `worktree`. The root base is `defaultBranch`, or `--base` when given.
2. Resolve the delegate from what is installed on this device, as `/my-command:task` resolves an added command. An unresolvable delegate is a stop, not a fallback.
3. Settle the forwarded flags against the resolved delegate's Flags section: accepted, dropped, or a stop (`--draft` under `god` or `work:god`); `--here` forces `--sequential`. Never guess a flag's fate from its name.
4. Fewer than three units is not worth orchestrating: hand it to the delegate as one run. For `work on`, fewer than three areas is one `/my-command:work --area <list>`.

## Step 2 — Decompose the goal into units

<!-- include-block: shared/batched-discovery.md -->
### Discovery runs as one batched pass

This is a step of the workflow, not a habit to recall. Run it whenever a phase of this command has to look at more than one file.

1. **Enumerate every path, pattern, and probe, then send them as parallel calls in one turn.** Read each file once, and pass every path to a single `git diff <base>...HEAD -- <path> <path> …`. `PreToolUse` gates refuse the serial, re-read, and per-item shapes and explain why when they do.
2. **Re-establish the read-before-write precondition after a compaction.** `Edit` and `Write` reject a file this *session* has not read. Inherited context, a continuation summary, and shell output do not satisfy that precondition, even though the summary reads as though they do. So after any compaction boundary, session continuation, or hand-off into this command, treat the precondition as unmet: enumerate the files the next edit pass will write, `Read` them in one batch (a targeted `offset`/`limit` slice counts), and edit only once that batch returns. Re-running the rejected `Edit` cannot clear the error — the batched `Read` is the fix, and doing it for the whole pass at once is what stops the same rejection repeating file after file.
<!-- /include-block -->

Read the repo enough to know what each unit touches, then decide five facts per unit before spawning anything:

- **The invocation:** one command with its surviving flags and criteria; drops written down here.
- **Branch and base:** `<type>/<kebab-summary>`, assigned up front so no two delegates derive the same name. Every parallel unit gets its own branch and worktree. An `fb` unit takes the existing branch the goal names; a `work` unit gets no branch; under `--here`, none is planned. Base: the root base, or the dependency's branch for a stacked unit (the merge target under `--delegate god`).
- **Files it touches**, as concretely as possible; Step 3 batches on them. A `work` unit's scope is its area.
- **Dependencies**, if any.
- **Model:** only when the goal or the repo's guidance (`AGENTS.md`, `CLAUDE.md`, a named plan doc) assigns one to that kind of work, as a value the `Agent` tool's `model` parameter accepts. Otherwise none (the `mycommand-delegate` tier). Never pick one yourself.

Three to eight units. More than eight is planned in full and dispatched in successive waves.

## Step 3 — Batch the units into waves

Only two things make a unit wait:

- **File-scope overlap.** Intersecting units are sequenced however independent they look. A clean textual merge is not independence.
- **A stated dependency** on an interface, migration, or command another unit introduces.

Everything else goes out together. **Dispatching independent units one after another is the failure this command exists to prevent.** Give each unit a lane (paths it owns, paths it must not touch) in its prompt.

Record the graph in the harness task list, not a file: one `TaskCreate` per unit, then `TaskUpdate` with `addBlockedBy` once every task exists. Build no other task store, progress file, or dashboard.

Under `--dry-run`, print the plan and stop before `TaskCreate`.

**The printed plan**, per unit: the full Step 4 invocation with flags in order; the branch, its **cut point**, and its **merge target** as separate fields; its lane; what it waits on; its model (or `inherit`) and what assigned it; and every dropped flag with the delegate that cannot parse it. `god`/`work:god` units show the run's `--into` (or the default branch); `task`, `fb`, and `work` units show no merge target and list `--into` among drops. A `work` unit shows its area and says its scope is undetermined. For the run: the delegate, the waves, the `--parallel` cap and any clamp, and any schedule change (`--here` forcing `--sequential`, one branch and PR).

## Step 4 — Dispatch each wave

Send a wave as multiple `Agent` calls in one turn, each `subagent_type: "mycommand-delegate"`, one per unit, star topology. A unit's model goes in that call's `model` parameter, never in the prompt.

**Do not wire workers to each other.** Peer messaging costs about 2.4–2.7x the tokens of a fan-out (150K vs 400K for three agents, 500K vs 1.2M for eight), and lanes already settled what they would negotiate. `--mesh` overrides this only when typed.

Keep each prompt to the invocation, criteria, branch, and lane; the command file and the definition already carry the rest.

<!-- include-block: shared/dispatch-worktree.md -->
### Make the workspace here, before the subagent exists

**A dispatched unit must never be the thing that creates or enters its own worktree.** Make it at the dispatch site, one `my-command-tools worktree begin --branch <name> --bootstrap` per unit, and hand the `path` it prints to that unit as `--worktree <path>`.

The reason is the shape of a wave rather than any one agent's judgement. Siblings go out in the same turn and run concurrently, so a lesson one of them learns is unreachable to the other four — they are already past the point where it would have helped. A note in the repo's own conventions has the same problem from the other side: the unit reads it only once it has been dispatched, with the repo root as its working directory, which is precisely the state in which the worktree call it is about to make cannot succeed. Every sibling in a wave hits the same refusal at the same step, so the fix belongs to the fan-out, not to any one agent (ADR 0023).

So the dispatch site does the work rather than handing out advice. Concretely, for every unit:

- Run `worktree begin` **here**, in this turn's setup, before composing the prompt. Its `path` is what makes the handover possible at all — a unit cannot be told about a directory that does not exist yet.
- Put `--worktree <path>` in the invocation, with the path copied byte for byte from that `path` field.
- Add the line **`Work through absolute paths under that worktree. Do not create a worktree and do not call EnterWorktree.`** to the unit's prompt. A subagent's working directory is the repo root, so an absolute path is the only form that resolves for it either way.
- Keep teardown here too. The unit that did not make the worktree does not remove it; collect the wave first, then end each branch's worktree from this session.

A unit dispatched **without** `--worktree` sets its own workspace up — this is a handover, not a new precondition on the delegate.
<!-- /include-block -->

A unit's prompt, naming the resolved delegate:

```
Run /<delegate> --worktree <path> <this unit's forwarded flags> <this unit's criteria>.
Branch: <type>/<kebab-summary>, cut from <base>. Own <paths>; do not touch <paths>.
Work through absolute paths under that worktree. Do not create a worktree and do not call EnterWorktree.
```

The flags are exactly the set the plan printed. `--base` carries this unit's base; `--into` carries the run's merge target, identical in every `god` invocation. Never add or re-derive a flag here.

An `fb` unit's workspace is made with `--existing` on `worktree begin`, since its branch exists:

```
Run /my-command:fb --target <existing branch> --worktree <path> <this unit's criteria>.
Own <paths>; do not touch <paths>.
Work through absolute paths under that worktree. Do not create a worktree and do not call EnterWorktree.
```

A `work` unit gets no workspace from here: its branches are unknown until `/my-command:work` reads the ledger, so `/my-command:work` makes each one at its own dispatch step.

```
Run /my-command:work --area <this unit's area> <this unit's surviving forwarded flags> <any extra context from the goal>.
Own that area alone; never select an idea filed under <the other units' areas>.
```

For `work:god` add `--delegate god`, plus `--into` when the run has one. `/my-command:work` claims each idea before coding, so a race resolves in the ledger.

`--parallel <n>` splits a larger wave, reported in the plan.

## Step 5 — Collect the wave, isolate the failures

Wait for the whole wave and read every result. One failed unit never cancels its siblings or ends the run.

- Record each failure with its cause.
- Retry at most once, and only when a retry could change the cause (a flaky gate, a transient network call).
- A unit whose retry fails is reported failed. Never re-decompose it, reroute it, or re-plan the wave.

Then record each Step 3 edge as a Jira `Blocks` link where both units carry an issue key: `/my-command:ticket link <blocker key> blocks <blocked key>`, called here, never through `--add`. Mint no key, invent no edge, skip keyless edges silently, and let no failed link stop the run.

Then dispatch the next wave.

## Step 6 — Synthesize the run

A subagent's report is never the outcome; end with one summary naming, per unit:

- the command, the forwarded flags it carried, and its model if any;
- the branch, and its base when not the root base;
- the PR (for a `work` unit, one line per idea with its slug);
- the verify verdict and tier the unit reported, or that verify was skipped;
- the outcome: shipped, merged, failed with its cause, or not dispatched.

Then one line for the run: units, how many landed, what is left for a human. Name every unit that merged with a red verify verdict, with its PR. Name every dropped flag and its units.

**Never batch-merge the resulting branches onto `main`.** To land them as one thing, merge them into an integration branch, verify there, and open one PR.

## Notes

- Announce up front when the run will merge (`--delegate god`, `work:god`), and for `work:god` that the count is unknown until the areas are read.
- A `work` unit delegates twice: `/my-command:work` hands each idea to `/my-command:task` or `/my-command:god`, which own branch and PR. The ledger is `/my-command:work`'s.
- <!-- include: shared/approval-own-call.md -->**A command that may need approval goes in its own Bash call** — `git fetch`, `git config`, and, as a narrow exception to the general rule to chain dependent mutations, branch-lifecycle operations such as checkout/switch, pull, remote-branch inspection, and local branch deletion. Folding one into an `&&` chain escalates approval to the whole compound command and costs a turn plus a retry. Put status output, pipes, and follow-up verification in separate read-only calls.<!-- /include -->
- Report each unit's branch up front and its PR at the end. <!-- include: shared/text-only-turn.md -->Deliver that report in this run's **closing turn** — the terminal step below — rather than alongside the tool call that precedes it.<!-- /include -->

## Step 7 — Close the run in a text-only turn

<!-- include-block: shared/closing-turn.md -->
**How a run ends depends on how it was invoked.** A message with text and zero tool calls ends the assistant's turn, and only such a message records an outcome.

- **Outermost** (the user typed this command) **and subagent** (dispatched with the `Agent` tool): close in a text-only turn. Make the last tool call, let it return, then reply with text alone.
- **Nested inline** (another command invoked this one with the `Skill` tool): this run hands back without spending a text-only turn. Write the report and the marker as text in the same message as the parent's next tool call. A text-only turn here would strand the parent's remaining steps.

In every case:

- **Anchor the ending before the first tool call.** Add "close the run in a text-only turn" (nested: "hand back to the invoking command in its next turn") to the todo list as its own last item. Mark it done in the same turn as the last real work, never in a tool call of its own.
- Every exit goes through this step: shipped, nothing to do, a gate failing, blocked, refused, or waiting for my answer. A run that stopped early says where it stopped and what is on the branch, and names `/my-command:revive <thread id>` when the thread id is known.
- The first line states the outcome on its own. Detail follows.
- The last line, alone and written exactly once, is `RETURN /<command>`: the name this run was invoked under, with any namespace prefix.
- My messages, and recap prompts or system notices after a compaction, get a text-only reply before any more tool calls. A compaction boundary is a checkpoint, not an ending: say where the run stands, and restore the anchor if it was lost.
- After a `SendMessage` or `Agent` call returns, close in a message of your own. Their output is not this turn.
<!-- /include-block -->
