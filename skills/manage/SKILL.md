---
name: manage
description: Orchestrate one multi-part goal across existing commands — decompose it into units of work, assign a branch to each, and delegate every unit to its own subagent in waves that cannot collide, then synthesize one report.
---

# Orchestrate a Multi-Part Goal

Take one multi-part goal, decompose it into units, and delegate each unit to an existing workflow in its own subagent: in parallel where units are independent, in sequence where they are not.

This workflow owns planning, routing, dependency ordering, batching, failure handling, and synthesis. **It never branches, commits, opens a pull request, merges, or tears down a worktree**; the delegate holds the worktree, and two owners corrupt a branch. Its unit of delegation is one invocation of one existing workflow, never "edit these three files".

Parse leading flags; everything else is the **goal**.

## Flags

- `--delegate task|god|fb|work|work:god` — `task` (default: it stops at an open pull request and leaves the merge to a human), `god`, `fb`, `work`, or `work:god`. `god` and `work:god` merge without asking, so they must be typed, never inherited.
  - **`fb` cannot cut a branch.** An `fb` unit runs `$fb --target <existing branch>` on a branch the goal names. A goal that cannot name one for an `fb` unit is a stop, not a new branch.
  - **`work` cuts one branch per idea itself**, so a `work` unit is planned around one area (see the `work on` form). `work:god` runs `$work --delegate god`, merging every idea's pull request: areas × ideas; like `god` it must be typed and is never inherited.
- `--parallel <n>` — units in flight at once. Default 3, cap 8 (a larger value is clamped and the clamp reported).
- `--sequential` — one unit at a time. Overrides `--parallel`.
- `--dry-run` — print the step 3 plan and spawn nothing: no task list, subagent, or branch.
- `--mesh` — peer messaging between workers. Off by default; see step 4.
- `--into <branch>` — the merge target for every merging unit, forwarded verbatim. The task workflow does not take it, so it is dropped for `task`, `fb`, and plain `work` units; `work:god` forwards it through `$work` to each `$god`. Without it `$god` merges into the default branch.
- Every other flag the task workflow recognizes (working in place, `--base`, `--draft`, `--sub`, `--add`, and any in its flag list) is forwarded to each `task`, `god`, and `work` unit, under the rules below.
- Anything else is part of the goal.

### The `work on` form

`work on <area 1>[, <area 2>, ...]` selects the `work` delegate, one unit per area, each `$work --area <area>`. `--delegate work` with a goal naming areas means the same.

- The area is both the unit and its lane: every idea sits in one area, so units select disjoint ideas, and `$work`'s claim is the backstop. Never compose `--idea` into a `work` unit.
- A `work` unit's file scope is unknown until `$work` reads the ledger, so it cannot be sequenced on overlap. Overlapping areas yield two pull requests to reconcile, not a corrupted branch. Say so in the plan; use `--sequential` for adjacent areas.
- `--parallel` bounds units, not ideas per unit; `$work`'s `--max` does not cap a unit either, since an area is an explicit selector.
- An unknown area is `$work`'s stop, and comes back as one failed unit like any other.

### Forwarded flags

A behaviour a delegate has a flag for is asked for with that flag, never described in the goal: a flag is composed into the invocation and printed in the plan, a sentence is not checkable.

**Never hand a delegate a flag it does not document.** Compare the forwarded set against the resolved delegate's own flag list; drop each undocumented flag from that unit and report the drop (per unit, per flag, naming the delegate). Never pass it anyway (it would be read as criteria) and never restate it in the criteria.

- **`task`** — everything except `--into` (it merges nothing). A dropped `--into` here suggests `--delegate god` was meant.
- **`god`** — working in place, `--base`, `--into`, `--add`. `--sub` is accepted and redundant. **`--draft` with `god` is a step 1 stop:** `$god` rejects it. Suggest `--delegate task --draft`.
- **`fb`** — only `--target`, filled from the goal. Every forwarded flag is dropped and listed.
- **`work` / `work:god`** — working in place, `--base`, `--draft`, `--add`, plus the planned `--area`. `--sub` is dropped. `--into` is dropped for `work` and kept for `work:god`. **`--draft` with `work:god` is a step 1 stop**, as with `god`; suggest a plain `work` unit.

**`--base` sets only the root of the branch plan:** the base for units that wait on nothing. A stacked unit is cut from the branch of the unit it depends on, so it has the interface it consumes. Under `--delegate god` a stacked unit is cut from the run's merge target instead, because `$god` merges and deletes the dependency's branch before the stacked unit is dispatched, and the merge target already carries the dependency.

**`--into` is uniform and never inherited down a stack.** Every merging unit carries the run's one `--into`. Cut point and merge target are independent, a stacked unit already holds its dependency's commits, and by its merge step the dependency's branch is deleted. Cut points fan out; merge targets all match. Two units showing different merge targets is a planning bug.

**Working in place forces `--sequential` and collapses the branch plan:** every unit runs in one checkout on one branch, yielding one branch and one pull request; say so in the plan and the report. `--base` is ignored with it; `--into` still applies.

## Steps

Ask the user only at a true branch point: an irreversible action the goal does not authorize, or a requirement genuinely missing.

1. **Settle the preconditions.**
   - `my-command-tools state` for `branch`, `defaultBranch`, `root`, and `worktree`. The root base is `defaultBranch`, or `--base` when given.
   - Resolve the delegate from the workflows installed on this device. An unresolvable delegate is a stop, not a fallback.
   - Settle the forwarded flags against the resolved delegate's flag list: accepted, dropped, or a stop (`--draft` under `god` or `work:god`); working in place forces `--sequential`. Never guess a flag's fate from its name.
   - Fewer than three units is not worth orchestrating: hand it to the delegate as one run. Under the `work on` form, fewer than three areas is one `$work --area <list>`.
2. **Decompose the goal into units.** Read the repository enough to know what each unit touches, in one batched pass, then decide five facts per unit before spawning anything:
   - **The invocation:** one workflow with its surviving flags and criteria; drops written down here.
   - **Branch and base:** `<type>/<kebab-summary>`, assigned up front so no two delegates derive the same name. Every parallel unit gets its own branch and worktree. An `fb` unit takes the existing branch the goal names; a `work` unit gets no branch; working in place, none is planned. Base: the root base, or the dependency's branch for a stacked unit (the merge target under `--delegate god`).
   - **Files it touches**, as concretely as possible; step 3 batches on them. A `work` unit's scope is its area.
   - **Dependencies**, if any.
   - **Model:** only when the goal or the repository's guidance (`AGENTS.md`, a named plan doc) assigns one to that kind of work. Otherwise none. Never pick one yourself.

   Three to eight units. More than eight is planned in full and dispatched in successive waves.
3. **Batch the units into waves.** Only two things make a unit wait:
   - **File-scope overlap.** Intersecting units are sequenced however independent they look. A clean textual merge is not independence.
   - **A stated dependency** on an interface, migration, or command another unit introduces.

   Everything else goes out together. **Dispatching independent units one after another is the failure this workflow exists to prevent.** Give each unit a lane (paths it owns, paths it must not touch) in its prompt.

   **Record the dependency graph in the session task list, not in a file**: one task per unit, then link the dependencies once every task exists. Build no other task store, progress file, or dashboard. A dry run prints the plan and stops here, before any task is created.

   **The printed plan**, per unit: the full step 4 invocation with flags in order; the branch, its **cut point**, and its **merge target** as separate fields; its lane; what it waits on; its model (or `inherit`) and what assigned it; and every dropped flag with the delegate that cannot parse it. Merging units show the run's `--into` (or the default branch); the others show no merge target and list `--into` among drops. A `work` unit shows its area and says its scope is undetermined until the ledger is read. For the run: the delegate, the waves, the `--parallel` cap and any clamp, and any schedule change (working in place forcing `--sequential`, one branch and pull request).
4. **Dispatch each wave** as simultaneous subagent spawns, one per unit, star topology. A unit's model is set on the spawn, never written into the prompt; where the runtime cannot set one, say so in the summary.

   **Do not wire workers to each other.** Peer messaging costs about 2.4–2.7x the tokens of a fan-out, and lanes already settled what they would negotiate. `--mesh` overrides this only when typed.

   **Make each unit's workspace here, before its subagent exists.** For every unit except a `work` one, run `my-command-tools worktree begin` (with `--existing` for an `fb` unit, whose branch exists) and pass the reported path as the unit's already-made worktree. The unit works by absolute path under it and creates no worktree of its own; it reports the path as still standing, and this run removes it after collecting the wave.

   A unit's prompt, naming the resolved delegate:

   ```
   Run $<delegate> --worktree <path> --defer-checks <this unit's forwarded flags> <this unit's criteria>.
   Branch: <type>/<kebab-summary>, cut from <base>. Own <paths>; do not touch <paths>.
   Work through absolute paths under that worktree. Do not create a worktree.
   ```

   The flags are exactly the set the plan printed. `--base` carries this unit's base; `--into` carries the run's merge target, identical in every merging invocation. Never add or re-derive a flag here. Keep each prompt to the invocation, criteria, branch, and lane; the delegate's own instructions carry the rest.

   **A `work` unit gets no workspace from here**: its branches are unknown until `$work` reads the ledger, so `$work` makes each one at its own dispatch step. Its prompt is `$work --area <this unit's area>` with its surviving forwarded flags and any extra context from the goal, told never to select an idea filed under another unit's area. For `work:god` add `--delegate god`, plus `--into` when the run has one. `$work` claims each idea before coding, so a race resolves in the ledger.

   `--parallel <n>` splits a larger wave, reported in the plan.
5. **Collect the wave, isolate the failures.** Wait for the whole wave and read every result. One failed unit never cancels its siblings or ends the run.
   - Record each failure with its cause.
   - Retry at most once, and only when a retry could change the cause (a flaky gate, a transient network call).
   - A unit whose retry fails is reported failed. Never re-decompose it, reroute it, or re-plan the wave.

   **Checks never hold a wave.** Each unit returns with its claims and its deploy marked as not checked yet, and this run checks them beside the next wave:

   - **Claims:** for each unit that changed something, `my-command-tools claims record --unit <agent id>` prints a `brief`. Hand it word for word to a fresh read-only subagent (the grader agent where installed), started together with the next wave and not counted against the concurrency cap. A claim that is only unsupported is corrected in this run's report and holds nothing. The verb reads Claude Code transcripts only: when it refuses, report that unit's claims as not checked.
   - **Deploy:** for each merged unit, `my-command-tools deploy-check --pr <number> --limit 0` before each wave. It reads once and does not wait. When `matched` names something that is not the deploy, report the deploy as not checked.
   - **A unit is broken** when the check shows its code is wrong, or its deploy failed. A failed step that is not the deploy, such as a notification after it, is reported and breaks nothing. Hold every unit not yet started that depends on it, directly or through another. Leave running and independent units alone.
   - **One fix per broken unit,** dispatched beside the next wave: `$god --defer-checks` cut from the merge target and landing on it, or `$fb --target <branch> --defer-checks` while the unit's pull request is open. Its criteria are that one claim and its evidence, and it reproduces the problem first. When it cannot, it changes nothing, the claim is corrected, and the held units are released. A failed deploy gets a fix only when the code caused it: a missing secret, a permission, or an outage goes to the user with the failed step named.
   - **Then bring the merged fix up the chain in dependency order:** `$mc --target <branch>` for each open dependent branch, waiting for its checks again, and one full `verify` on the fixed merge target for units that had already merged on top. Never write to a branch while its own unit works on it. Held units start once the fix has merged, or, for a fix on an open pull request, once its branch is pushed, cut from that branch. When the fix does not land or `$mc` needs a human, they stay held and are reported.
   - **At the end,** run the checks still owed together, then `deploy-check --pr <number>` for each deploy without a final result; it stops five minutes after that merge. Check this run's own added lines with `claims record --report <file>`, and pass a checked unit's statements on in their own wording.

   Then record each step 3 edge as a Jira `Blocks` link where both units carry an issue key, with `$ticket link <blocker key> blocks <blocked key>`, called here, never through `--add`. Mint no key, invent no edge, skip keyless edges silently, and let no failed link stop the run. Then dispatch the next wave.
6. **Synthesize the run.** A subagent's report is never the outcome; end with one summary naming, per unit:
   - the workflow, the forwarded flags it carried, and its model if any;
   - the branch, and its base when not the root base;
   - the pull request (for a `work` unit, one line per idea with its slug);
   - the verify verdict and tier the unit reported, or that verify was skipped;
   - its claims (checked and corrected, or not checked and why), its deploy, and any fix with its pull request;
   - the outcome: shipped, merged, failed with its cause, held with the reason, or not dispatched.

   Then one line for the run: units, how many landed, what is left for a human. Name every unit that merged with a red verify verdict, with its pull request. Name every dropped flag and its units.

   **Never batch-merge the resulting branches onto the default branch.** To land them as one thing, merge them into an integration branch, verify there, and open one pull request.

## Notes

- Announce up front when the run will merge (`--delegate god`, `work:god`), and for `work:god` that the count is unknown until the areas are read.
- A `work` unit delegates twice: `$work` hands each idea to `$task` or `$god`, which own branch and pull request. The ledger is `$work`'s.
- Issue a command that may need approval (`git fetch`, `git config`, branch checkout, pull, remote-branch inspection, local branch deletion) as its own shell call, never inside an `&&` chain.
- Report each unit's branch up front and its pull request at the end.

## Closing turn

Close the run in a text-only turn: one final message with text and zero tool
calls, sent after the last tool call returns. Only such a message records an
outcome. How the run ends depends on how it was invoked:

- Invoked directly by the user, or dispatched as a subagent: close in a
  text-only turn.
- Invoked inline by another workflow in the same session: this run hands back
  without spending a text-only turn. Write the report and the return marker as
  text in the same message as the invoker's next tool call; a text-only turn
  there would strand the invoker's remaining steps.

In every case:

- Anchor the ending before the first tool call: add "close the run in a
  text-only turn" (inline: "hand back to the invoking workflow in its next
  turn") to the todo list as its own last item. Mark it done in the same turn as
  the last real work, never in a tool call of its own.
- Every exit goes through this step: shipped, nothing to do, a gate failing,
  blocked, refused, or waiting for an answer. A run that stopped early says
  where it stopped and what is on the branch.
- The first line states the outcome on its own. Detail follows.
- The last line, alone and written exactly once, is `RETURN` and the name this
  run was invoked under.
- User messages, and recap prompts or notices after a compaction, get a
  text-only reply before any more tool calls. A compaction boundary is a
  checkpoint, not an ending: say where the run stands and which units are still
  in flight, and restore the anchor if it was lost.
- After a message to another agent or a subagent's result returns, close in a
  message of your own. Their output is not this turn.
