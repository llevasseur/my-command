---
description: Run a wayfinder — a named campaign of related work tracked as markdown plans in the repo rather than on an issue tracker: one base branch, a map of active tasks, one /my-command:task per ticket, and a summary appended as each lands
argument-hint: "[--unattended] [--integration <branch>] [--here|-h] [--base <branch>] [--draft|-d] [--add|-a <command + prompt>[, <command + prompt>]] <start|add task|execute|complete|close> <description>"
---

A **wayfinder** is a named campaign of related tasks that ship together, tracked entirely in markdown inside the repo, with **no issue tracker or project board**, so everything is reviewable in a diff.

The request is the text in the `<command-args>` block above. Parse leading flags off the front; the rest names the **operation** and its subject.

**Announce the operation before acting**: start, add task, execute, complete task, or close.

**Git plumbing runs through `my-command-tools`**, whose verbs print JSON; read the fields rather than re-deriving them. `state` supplies the default branch (never hardcode `main`) and is the integration-branch fallback at start; after start, the **map** supplies it. If the bare call answers `command not found`, use `~/.claude/my-command/toolkit/bin/my-command-tools` (or `~/.codex/my-command/toolkit/bin/my-command-tools`), run `doctor` through it, and report the `onPath` fix. Never fall back to hand-rolled shell.

<!-- include-block: shared/step-marker.md -->
**Open the first message of each step with `STEP <n>/<N>`.** Copy `<n>` from the `## Step` heading as written (`1.5` stays `1.5`, and `0` stays `0`). `<N>` is the number of `## Step` headings in this command. A command with no `## Step` headings writes no marker.
Every step you enter gets its marker, a fractional one such as `2.5` included. Write it once per entry, including a re-entry after a correction, and still name the step in prose.
<!-- /include-block -->

Inside T3 Code (this session can call `mcp__t3-code__*` tools), run `my-command-tools section t3-host` before the first step and follow it alongside this command.

## Flags

### Forwarded to the ticket run

Forwarded verbatim only when this run **executes a ticket**; charting operations ignore them. The ticket runner owns their semantics.

- `--here` / `-h` — execute the ticket on the current branch, no worktree.
- `--base <branch>` — the ticket's cut point instead of `wayfinder/<slug>`. Nothing else: it is not the integration branch.
- `--draft` / `-d` — draft ticket PR. **Refused with `--unattended`**, since `/my-command:god` rejects drafts; say to run without `--unattended` if tickets should stay draft.
- `--add` / `-a` — extra commands for the ticket run, as comma-separated `<command> <prompt>` entries.
- `--defer-checks` — added to the ticket's `/my-command:task` or `/my-command:god` line, which then leaves its claim check and its deploy to the command that dispatched this run. The report says they are not checked yet. Set by `/my-command:dev`, not typed.
- Anything else names the operation and its subject.

### Owned here

- `--integration <branch>` — the campaign's **integration branch**: what `wayfinder/<slug>` is cut from and what the planning and campaign PRs target. **Read on `start` only**; it is written into the map and every later operation reads it from there (a retyped flag is ignored). Absent, it is `defaultBranch` from `my-command-tools state`. Ticket PRs are untouched by it; they target `wayfinder/<slug>`. It is not `--base` and `--base` is not it.
- `--unattended` — authorise this run to merge the PRs it opens, and route ticket execution to `/my-command:god` instead of `/my-command:task`. **It must be typed on the invocation that acts.** Never infer it from a parent command, an earlier operation, or the map. Without it, this command opens PRs and merges nothing.
  - **Say in the opening announcement that this run will merge.**
  - The map's Agent kickoff prompt is the one place the flag is written for the next agent to type, and only when the map records `**Unattended:** yes`.
  - Read `~/.claude/my-command/references/wayfinder.md` only when a run must justify how `--unattended` or `--integration` behaves.

## Mental model

- One wayfinder has one **integration branch** (resolved at start, written into the map, read from there after), one **base branch** `wayfinder/<slug>` cut from it, and one **mode**, `**Unattended:** yes|no`, fixed by whether `--unattended` was typed at start. The mode only decides which closing block the kickoff prompt gets; it never authorises a merge.
- One **map** at `<plans>/wayfinder-<slug>.md` lists active tasks and logs completed ones.
- Each task has one **plan** at `<plans>/<slug>-NN-<task-slug>.md` and one branch `task/<slug>-NN-<task-slug>` cut from the base branch. **Every ticket PR targets the base branch, never the default branch.**
- `<plans>` is the repo's plans directory: `docs/plans/` where it exists, otherwise what the docs convention names. Resolve it once at start, record it in the map, and never invent a second location.
- Everything under `<plans>` is scheduled scaffolding; the durable record is the merged code and the repo's feature, spec, and decision docs. A finished plan is **marked done in place** and kept for the campaign's life so any task can restart from what was asked. The **final `zz` ticket** deletes every plan; the map goes at close.

```
<integration branch>              (--integration <branch>, else the default branch)
 └── wayfinder/<slug>            (base branch — accumulates every ticket)
      ├── task/<slug>-01-...     (/my-command:task --base wayfinder/<slug>)
      ├── task/<slug>-02-...     (/my-command:task --base wayfinder/<slug>)
      └── ...                    → one PR wayfinder/<slug> → integration branch at the end
```

Exactly two PRs target the integration branch: the **planning PR** at start (the map and plans) and the **campaign PR** at close (the built code). Each is one branch, one PR, not a batch merge.

## Steps

1. **Read live state first**: `my-command-tools state`, then the map if one exists. The map, not memory, says which tasks are active and which branch the campaign integrates with.
2. **Run only the matching operation.** Each is re-runnable: re-read the map, act, regenerate the docs index, report.
3. **Report** the operation, map path, branch, and any PR as the closing turn.

<!-- include-block: shared/batched-discovery.md -->
### Discovery runs as one batched pass

Whenever a phase of this command looks at more than one file:

1. **List every path, pattern, and probe first, then send them as parallel calls in one turn.** Read each file once, and pass every path to a single `git diff <base>...HEAD -- <path> <path> …`. `PreToolUse` gates refuse the serial, re-read, and per-item shapes and explain why when they do.
2. **After a compaction, continuation, or hand-off, `Read` every file the next edit pass will write, in one batch, before editing** (an `offset`/`limit` slice counts). `Edit` and `Write` reject a file this session has not read, and a summary or shell output does not count as a read. Re-running the rejected `Edit` cannot clear the error.
<!-- /include-block -->

Complete and close read the map and every plan: enumerate them from one listing and read them all in one turn.

## Task status vocabulary

A task's **Status** in the map is exactly one of six values, with no sub-states. It tells a resuming agent why a task is not running, and so what to do:

| Status | Means | What a resuming agent does |
|--------|-------|----------------------------|
| `todo` | Never started. No branch, no worktree, no PR, nothing to read. | Pick it up and execute it. |
| `in-progress` | A ticket run is executing it right now. | Leave it alone **while that run is live**. If nothing is behind it, read the branch and then **rewrite the row** — see below; a stale `in-progress` is the one row that can freeze a campaign. |
| `paused` | Deliberately stopped, and resumable exactly as it stands. Nothing is wrong with it. | Pick it back up and carry on from where it stopped. |
| `blocked-limit` | Stopped mid-run because the usage window or rate limit ran out. **Nothing is wrong with the work** — the clock ran out, not the plan. | Resume it once the window resets. Until then execute a different task rather than waiting on it. |
| `rejected` | I reviewed it and turned it down. | **Do not retry it.** It needs a new decision from me, or a rewritten plan. Report it and move on to another task. |
| `redo` | The work landed but has to be done again differently. | Restart it from the plan: read the Note for what must differ, then execute it as a fresh run. |

Three stopped statuses are not interchangeable: `todo` was never attempted; `rejected` was attempted and refused by a human, so it is the one a resuming agent never acts on alone; `blocked-limit` was attempted, not judged, and resumes when the window resets. `paused` is like `blocked-limit` but stopped by choice.

### Repairing a stale `in-progress` row

A run whose usage window ran out rarely gets a turn to write `blocked-limit`, so its row stays `in-progress`, reads as live, and each later agent skips it until every row is `in-progress` and nothing runs.

**Repair comes before picking a task.** For each `in-progress` row, check for a live worktree, a branch pushed within the run's lifetime, or an open PR. If one exists, leave it. If not, read the branch and rewrite the row:

- Work on the branch, nothing judged → **`blocked-limit`**, Note saying the run stopped without recording a status and when the window resets.
- Nothing worth resuming → **`todo`**, Note empty.

Never delete the row or leave it `in-progress` once no run is behind it. Repair every stale row, then pick a task.

### The Note column

The **Active tasks** table carries one short free-text **Note** beside Status.

- **Required** for `rejected` (my objection), `blocked-limit` (reset time), and `redo` (what must differ). One clause.
- **Empty** for `todo`, `in-progress`, and `paused`.

Add no other column and no sub-states; detail belongs in the Note or the plan.

## Operations

### 1. Start a wayfinder

1. Pick a short kebab-case **slug** (e.g. `auth-revamp`); confirm it with me if the request is ambiguous.
2. **Resolve the integration branch once**: `--integration` if typed, else `state`'s `defaultBranch`. Confirm it exists on origin. **Announce the branch and whether it came from the flag or the repo default.**
3. Cut `wayfinder/<slug>` from the up-to-date integration branch.
4. Create the map from the **Map template**, recording the integration branch and an instantiated **Agent kickoff prompt**. From here the map is the record.
   - **Record the mode**: `**Unattended:** yes` if `--unattended` was typed on this `start`, else `no`. A map with no such line reads as `no`.
5. Create the plans you can specify now with **Add a task**.
6. **Create the final ticket `<slug>-zz-retire-done-plans`** with a real plan and branch, last in **Active tasks** (`zz` keeps it last). Criteria: delete every `<plans>/<slug>-*.md`, its own included, regenerate the docs index, and leave the map for **Close**. It is not optional: it is the only thing that ever removes the plans.
7. Regenerate the docs index (*Index upkeep*) and commit the map and plans on the base branch.
8. **Open the planning PR with `/my-command:pr`** from the base branch while it holds only that commit. **It targets the map's integration branch**: `/my-command:pr` targets the default branch, so when they differ run `gh pr edit <number> --base <integration branch>` and confirm it landed. **By default do not draft or merge it; I review every PR.** With `--unattended` typed here, wait for green and merge it. It must land before any ticket branch is cut.
9. Report the integration branch, base branch, recorded mode, map path, planning-PR link, and kickoff prompt.

Create no issues, labels, or project-board items.

#### Agent kickoff prompt

Add this to a new map after the goal and before **Active tasks**. Replace every placeholder; keep it plain-language and provider-neutral (no model, vendor, or product-specific command names).

````markdown
## Agent kickoff prompt

Paste this into an agent CLI from the repository root to begin or resume execution:

```text
Continue the `<slug>` wayfinder in this repository.

Read the repository instructions, the wayfinder workflow at <workflow-path>, and the campaign map
at <plans>/wayfinder-<slug>.md. Inspect the live Git and worktree state before making changes.

Execute the next unblocked active task from the map. A task is eligible when its status is one of:
never started, deliberately paused, stopped because a usage window ran out (and that window has
since reset), or marked for redoing differently. Never re-execute a task a human rejected — that
one needs a new human decision or a rewritten plan, so report it and pick another.

The campaign's final task — the one numbered `zz`, which deletes the campaign's plan files — is
executed only once it is the last active task left. Skip it while any other task is still active,
and never treat it as done work or drop it from the map: it is the only thing that removes the
plan files, so a campaign that skips it leaves its scaffolding in the repository permanently.

Before choosing a task, repair any task marked in progress that no run is actually behind — check
for a live worktree, a recently pushed branch, or an open pull request. A run stopped by a usage
window usually never gets the turn in which it would have recorded that, so a task can sit marked
in progress with nothing running it, and skipping it every time is how a campaign stalls with every
row marked in progress and nothing executing. Where a run is behind it, leave it. Where none is,
read the branch and rewrite the status: stopped with work in hand becomes stopped-by-usage-window
with a note saying no status was recorded, and stopped with nothing worth resuming becomes never
started. Repair every such row first, then pick a task from the repaired map.

Read its linked plan completely, mark it in progress, then run the task workflow against the plan's
criteria with the campaign base branch as its base, so the work happens in an isolated worktree and
is carried through cleanup and a pull request. Retarget that pull request to the campaign base
branch if the task workflow opened it against the default branch. Follow every repository
verification, documentation, and visual-proof requirement.

If you stop before the pull request is open, set the task's status to say why — deliberately paused,
or stopped because the usage window ran out — with a short note, rather than leaving it marked in
progress.

When reporting back, include the task completed, verification results, the pull-request link, and
any remaining risks or decisions.

<closing block — one of the two below, chosen by the map's **Unattended:** line>
```
````

`<workflow-path>` is this workflow's repo-relative location. If every active task is blocked (`rejected` is blocked on a human, `blocked-limit` on the clock), report the blocker instead of starting unrelated work. If none remain, report the campaign ready to close.

##### The closing block is generated, not fixed

Write exactly one of these in place of the placeholder, chosen by the map's `**Unattended:**` line:

**`**Unattended:** no` — the reviewed default:**

```text
Stop after opening the pull request so a human can review it. Never merge it, and never leave it
targeting the default branch.
```

**`**Unattended:** yes` — resume the campaign the way it was started:**

```text
This campaign is recorded as unattended in the map header above, so resume it that way: type this
workflow's `--unattended` flag on the invocation you run. That routes the ticket through the
merge-through runner, which resolves conflicts, waits for checks, retargets the pull request onto
the campaign base branch, and merges it there. Do not stop at the open pull request — carry the
ticket through to merged, and never leave it targeting the default branch. Include the merge in
what you report back.
```

**Name no runner command in the prompt**, and carry no flag it was not generated with.

### 2. Add a task to the wayfinder

1. Read the map for the next number `NN`.
2. Write the plan to exactly `<plans>/<slug>-NN-<task-slug>.md`, opening with the **Plan header**. State criteria plainly enough to hand `/my-command:task` unedited, and end with the **Start here** list.
3. Add an **Active tasks** row: number, task slug, plan link, branch `task/<slug>-NN-<task-slug>`, status **`todo`**, Note empty. `todo` is the only status this operation writes.
4. Regenerate the docs index. Report the task and plan path.

### 3. Execute a task

**Ticket execution is an existing command**, which owns the worktree, bootstrap, verification, commits, `/my-command:clean`, and `/my-command:pr`. Never hand-roll any of it.

- **Default: `/my-command:task`**, which stops at an open PR and leaves me the merge.
- **`--unattended`: `/my-command:god`**, which adds conflict resolution, CI, retargeting onto its merge target, and the merge. The target must be named with `--into`, or it is the default branch.

**Eligible statuses:** `todo` (start), `paused` (resume as is), `blocked-limit` (resume once the window resets, otherwise pick another), `redo` (restart from the plan per the Note). **Never execute `rejected`**: report it and pick another. `in-progress` belongs to a live run.

**The `zz` ticket runs last**, only when nothing else is active; running it early deletes plans still needed.

1. Read the task's plan in full.
2. Mark it **`in-progress`** and clear any Note.
3. Invoke the runner:
   ```text
   /my-command:task --base wayfinder/<slug> [forwarded flags] <the plan's criteria>
   /my-command:god --base wayfinder/<slug> --into wayfinder/<slug> [forwarded flags] <the plan's criteria>   # --unattended only
   ```
   Put the plan's **Start here** list after the criteria, word for word.
   **The `/my-command:god` form needs both `--base` (cut point) and `--into` (merge target).** Without `--into`, `/my-command:god` retargets the PR onto the default branch and merges there. **A ticket that cannot be given `--into` is a stop, not a merge.**
4. **Retarget the ticket PR to the base branch** as soon as `/my-command:pr` opens it, and confirm it landed:
   ```bash
   gh pr edit <number> --base wayfinder/<slug>
   ```
   - Under `--unattended`, `/my-command:god` retargets onto `--into` itself before merging. Confirm from its report that the PR merged into `wayfinder/<slug>`.
5. **By default, do not merge; I review every PR.** Under `--unattended`, `/my-command:god` performs the merge.
6. **If the ticket stops before it lands, write why**, never leaving `in-progress`:
   - Usage window or rate limit ran out → **`blocked-limit`**, Note naming the reset.
   - Stopped deliberately, resumable → **`paused`**, Note empty. A normal event.
   - I turned it down → **`rejected`**, Note carrying my objection. Never re-execute it.

   Otherwise it landed, and **Complete a task** records it.

### 4. Complete a task

Run after a ticket PR merges into the base branch.

1. Confirm the base branch carries the merged work.
2. **Mark the plan done in place**: its `**Status:**` becomes `done · YYYY-MM-DD`. Do not delete, move, or copy it.
3. **Append a Completed entry** from the template, describing what was *actually built*, deviations included.
4. **Remove the task's row** from **Active tasks**. The Completed entry replaces it; there is no `done` among the six statuses.
5. Regenerate the docs index and commit the map edit and the plan flip together on the base branch.

The plan stays because it records what was **asked**, which only it can hand to a runner again; the Completed entry records what was built.

**Re-opening a completed task is the only path that writes `redo`.** Restore its row with status **`redo`** and a Note naming what must differ, keep its Completed entry, flip its plan back to `active`, and amend the plan.

The `zz` completion has no plan left to mark: run steps 3–5, skip step 2, and say so.

### 5. Close the wayfinder

Run when every task is complete and the durable docs exist.

1. Confirm each completed task produced its durable feature, spec, or decision doc. The Completed log is scaffolding.
2. **Confirm `<slug>-zz-retire-done-plans` has landed.** If it exists unrun, execute it now; if the map never carried it, add it and execute it. **Never sweep the plans by hand here.**
3. Open **one** PR from `wayfinder/<slug>` to the **integration branch the map records** with `/my-command:pr`, summarising the campaign and linking the Completed log. Read the branch from the map, never `state`. Retarget with `gh pr edit <number> --base <integration branch>` when it differs and confirm before merging anything. **By default, do not merge it.** With `--unattended` typed here, merge it once green.
4. **After it merges**, delete the map, regenerate the docs index, and commit as `chore: retire <slug> wayfinder scaffolding` (in the campaign PR if still open, else a small follow-up PR). A `<plans>/<slug>-*.md` still standing means the `zz` ticket was skipped: go back to step 2. Then delete the base branch locally and on origin.

## Plan header

Every plan opens with this header, above its criteria:

```markdown
# <slug>-NN — <task title>

**Wayfinder:** `<slug>`
**Branch:** `task/<slug>-NN-<task-slug>`
**Status:** active
```

The plan's `**Status:**` takes two values: `active`, and `done · YYYY-MM-DD` once its PR merged and **Complete a task** ran. **It is not the map's Status column**: that describes a table row, which a completed task loses; this describes the file, which it keeps. Never copy a plan to an `archive/` or `done/` directory; a second copy drifts.

### Start here

Every plan except `zz` ends with a short list of what its ticket needs, so the agent that builds it does not search the repo for what charting already found:

```markdown
## Start here

Read these first, in one batch. This list is a starting point and not a limit. It can miss
something, and line numbers move, so look further whenever the work needs it.
Checked at `<short sha>`.

- `<path>:<first line>-<last line>` — <what is there and why this ticket needs it>
- `<path of a spec or decision doc>` — <the decision that applies, in one line>
```

At most ten entries. Open each range before listing it, and give the narrowest one that holds the point. List a file the ticket creates by its path alone. When earlier tickets have landed since the list was checked, the ticket's agent trusts the code over the list. Choose the entries by judgement: build no scoring or ranking.

## Map template

Write to `<plans>/wayfinder-<slug>.md`, carrying whatever frontmatter the repo's docs bundle requires:

```markdown
# Wayfinder — <Human Name>

**Slug:** `<slug>`
**Integration branch:** `<resolved integration branch>` (this campaign is cut from it and merges back into it; the planning and campaign PRs target it)
**Base branch:** `wayfinder/<slug>` (cut from the integration branch above; every ticket PR targets it)
**Unattended:** `<yes|no>` (fixed at start by whether `--unattended` was typed there; `yes` means the kickoff prompt below resumes this campaign unattended)
**Plans directory:** `<plans>`
**Started:** YYYY-MM-DD
**Goal:** <one sentence — what this campaign ships>

> Ephemeral scaffolding, on a schedule. Every `<slug>-*.md` plan beside this file stays here for the
> campaign's life — marked done once its task lands — so any task can be restarted from what was
> asked. The final ticket `<slug>-zz` deletes them all; this map goes when the wayfinder closes. The
> durable output is the merged code and the repo's feature and spec docs.

## Active tasks

| # | Task | Plan | Branch | Status | Note |
|---|------|------|--------|--------|------|
| 01 | <task slug> | [<slug>-01-...](<slug>-01-....md) | `task/<slug>-01-...` | todo | |
| zz | retire-done-plans | [<slug>-zz-retire-done-plans](<slug>-zz-retire-done-plans.md) | `task/<slug>-zz-retire-done-plans` | todo | Final ticket — deletes every plan. Execute last. |

<!--
Status is exactly one of these six:
  todo          — never started; nothing to resume. Pick it up.
  in-progress   — a ticket run is executing it now. Leave it alone.
  paused        — deliberately stopped, resumable as-is. Pick it back up.
  blocked-limit — the usage window ran out mid-run; nothing is wrong with the
                  work. Resume it once the window resets.
  rejected      — a human reviewed it and turned it down. Do NOT retry it; it
                  needs a new human decision or a rewritten plan.
  redo          — the work landed but must be done again differently. Restart
                  it from the plan.
Note is required for blocked-limit, rejected, and redo; empty for the rest.

The `zz` row is this campaign's final ticket. It always sorts last, it is executed
after every other task, and it deletes every plan in this directory. Do not drop it:
nothing else removes them, so without it they outlive the campaign permanently.
-->

## Completed

<!-- newest first; one entry appended per task completion -->
```

## Completed entry template

Append under the map's **Completed** heading as each task finishes:

```markdown
### <slug>-NN — <task title> · YYYY-MM-DD

**Built:** <what actually shipped, 1–3 sentences>
**Key files:** `path/one.ts`, `path/two.tsx`
**Docs:** <feature/spec doc added or updated, or "none">
**Follow-ups / deviations:** <anything left, or "none">
```

## Index upkeep

Where the repo's docs are a generated bundle, whenever a plan or the map is added or deleted, regenerate the listings, re-run the bundle's check until clean, and commit the index with the change. For okq: `okq --bundle docs index`, then `okq --bundle docs index --check`. A repo with no generated index has nothing to do; say so.

## Merging under `--unattended`

Only for a run with `--unattended` typed on it; otherwise this command issues no merge.

Three merges are authorised: the **planning PR**, each **ticket PR** (by `/my-command:god` into `--into wayfinder/<slug>`), and the **campaign PR**. The planning and campaign PRs land on the map's integration branch; confirm each is based on it before merging. Never merge a PR this run did not open, never use `--admin`, never force-push, and never merge a red PR.

<!-- include-block: shared/merge-command-forms.md -->
### Merge command forms

The merge steps are where this pipeline's failed shell calls concentrate, and almost every one is a rejected merge re-issued verbatim. Read the error text and branch on it; never send the same call twice.

- **Merge only on a passing full run that covers the exact commit being merged:** green PR checks that run the repo's tests, or, where the repo has none, a passing `my-command-tools verify` on that commit. A merge from the base or a late fix makes a new commit, so an earlier run no longer covers it.
- **Merging a PR into the default branch** is `gh pr merge <number> --<method>`, issued **once**, and **never with `--delete-branch`**. That flag runs a local branch cleanup after the merge, which fails with `fatal: '<default>' is already used by worktree at …` on any device that keeps the default branch checked out — so the merge lands and the call still exits 1, reporting a failure for work that succeeded. Delete the branch as its own step instead — see the cleanup bullet below. Its rejections are states, not usage errors:
  - `Merge already in progress`, or a failing `mergePullRequest` GraphQL call — GitHub accepted a merge and is still processing it. **Do not re-issue it.** Read the outcome instead: `my-command-tools prs view <number>`, whose result already carries `state`, `mergedAt`, and `mergeStateStatus`. `MERGED` is success, and the run continues at its next step. Only a PR that settles back to `OPEN` is merged again, and then once.
  - Pending required checks — a wait, not a refusal. Re-issue the identical command **with `--auto`** and record the PR as queued.
  - `not mergeable`, `BLOCKED`, or `BEHIND` — the default branch moved. Run `/my-command:mc -t <branch>`, then retry the merge once.
  - Never reach for `--admin`, `gh api -X PUT .../merge`, or a `GH_TOKEN=` re-run to get past any of these.
- **Deleting a branch once its PR is merged** is `my-command-tools cleanup --branch <branch>`, and it replaces composing the local and remote deletions by hand. It settles both halves from the PR rather than from git's answer, which is what makes the two recurring post-merge errors unreachable rather than merely explained: a squash merge leaves no shared history, so `git branch -d` calls the branch unmerged and the verb deletes it on the PR's evidence instead; GitHub's auto-delete setting takes the remote ref at merge time, so the verb asks `git ls-remote` first and reports `already-absent` as an outcome rather than pushing a delete that exits 1. Its answer names both halves — read `local.reason` and `remote.reason` and move on. `local.reason: "not-merged"` is the one refusal that means something: no merged PR was found and the branch's commits exist nowhere else, so escalating to `git branch -D` by hand would discard them. `--keep-remote` and `--keep-local` skip a half deliberately. A worktree still holding the branch reports `checked-out` with the path; `my-command-tools worktree end --branch <branch>` removes that first.
- **Merging the default branch into a branch** addresses a worktree by path rather than by changing directory: `git -C <path> merge --no-edit origin/main`, `git -C <path> diff --name-only --diff-filter=U`, `git -C <path> push origin HEAD`. Never `cd <dir> && git …`: a worktree session is rarely where that path resolves (ADR 0026). The toolkit takes the path as a flag for the same reason: `my-command-tools verify --cwd <path>`.
- A refusal that comes from the harness rather than from `gh` is final. Surface it and carry on with the rest of the run.
<!-- /include-block -->

## Notes

- **Never leave a ticket PR targeting the default branch.** Only the planning and campaign PRs leave `wayfinder/<slug>`, and they target the integration branch.
- **`--integration` and `--base` are different.** `--integration` is the campaign's cut point and landing branch; `--base` is one ticket's cut point, forwarded verbatim. Naming one never sets the other.
- **After start, the integration branch and the mode are read from the map only**, never `state`, the flag, or the checked-out branch. Re-deriving them is how a resumed campaign retargets at the default branch.
- **Keep the Status column true.** However a ticket run ends short, write `paused`, `blocked-limit`, or `rejected` before the run is over. Pausing and resuming a long unattended campaign is normal, not an incident.
- **By default this command merges nothing.** Only `--unattended` typed on the acting invocation authorises the planning, ticket, and campaign merges. `**Unattended:** yes` in the map authorises nothing; it only picks the kickoff prompt's closing block (ADR 0006).
- **Mark done in place, don't archive or delete at completion.** The `zz` ticket deletes the plans; close removes the map.
- **Base every decision on live git state**; confirm the branch before cutting another.
- If the request names none of the five operations clearly, ask one focused question rather than guessing.
- <!-- include: shared/approval-own-call.md -->**A command that may need approval goes in its own Bash call** — `git fetch`, `git config`, and, as a narrow exception to the general rule to chain dependent mutations, branch-lifecycle operations such as checkout/switch, pull, remote-branch inspection, and local branch deletion. Folding one into an `&&` chain escalates approval to the whole compound command and costs a turn plus a retry. Put status output, pipes, and follow-up verification in separate read-only calls.<!-- /include -->
- <!-- include: shared/gh-identity.md -->This device is logged in as more than one GitHub account, and `gh`'s GraphQL-backed writes (`gh pr create`, `gh pr edit`) authenticate as whichever one is active — so on a repo owned by another of them GitHub answers `must be a collaborator`. That is the wrong identity, not a permission to request, and the right account is not a guess: it is the remote's owner. `my-command-tools pr` resolves it internally and reports the `identity` that worked, so nothing extra is needed there. For any other `gh` write, ask the toolkit — `my-command-tools identity` names the `owner`, the `active` account, and the one plain `select` command, and `my-command-tools identity --select` runs it. **Never compose `GH_TOKEN="$(gh auth token --user <login>)" <command>`**: an assignment wrapping a command substitution is refused on shape, and it guesses at a login the remote already states.<!-- /include -->
- <!-- include: shared/refusal-final.md -->A refusal of a **PR merge or a remote-ref deletion is final.** Surface it to the human and carry on with the rest of the work. Re-expressing the same operation is refused for the same reason and costs a second turn: `gh api -X PUT .../pulls/N/merge` is `gh pr merge`, and `gh api --method DELETE .../git/refs/heads/...` is `git push origin --delete`, so neither is a narrow retry — nor is re-running one under `GH_TOKEN=...`.<!-- /include -->
- Report the operation, map path, branch, any PR link, and under `--unattended` which PRs this run merged. A start also names the integration branch and its source; a close names the campaign PR's target. <!-- include: shared/text-only-turn.md -->Deliver that report in this run's **closing turn** — the terminal step below — rather than alongside the tool call that precedes it.<!-- /include -->

## Close the run in a text-only turn

<!-- include-block: shared/closing-turn.md -->
Only a message with text and zero tool calls ends the turn and records an outcome.

- **Typed by the user, or dispatched with the `Agent` tool:** after the last tool call returns, close in a text-only turn.
- **Invoked by another command with the `Skill` tool:** this run hands back without spending a text-only turn, which would strand the parent's remaining steps. Put the report and marker as text in the same message as the parent's next tool call.

Either way:

- Anchor it before the first tool call: make "close the run in a text-only turn" (nested: "hand back to the invoking command in its next turn") the last todo item. Mark it done alongside the last real work, never in a call of its own.
- Every exit closes this way: shipped, nothing to do, a failed gate, blocked, refused, or waiting for my answer. An early stop says where, what is on the branch, and `/my-command:revive <thread id>` when known.
- The first line states the outcome on its own. The last line, alone and written once, is `RETURN /<command>`, the name this run was invoked under, with any namespace prefix.
- Answer my messages, and recap prompts or notices after a compaction, in text before more tool calls: say where the run stands, and restore a lost anchor. A compaction is not an ending.
- A `SendMessage` or `Agent` result is not this close. Write your own.
<!-- /include-block -->

For this command: lead with which operation ran and what it changed (the integration branch, base branch, and planning PR on a start; the plan path on an add; the ticket PR on an execute; the map entry on a complete; the campaign PR on a close) or with what stopped the run.
