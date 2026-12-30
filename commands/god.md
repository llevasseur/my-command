---
description: Take a task all the way to merged — run /my-command:task, have the PR reviewed independently with /my-command:review, resolve conflicts with /my-command:mc, wait for CI, merge the PR into main, pull main, then check its own report and the deploy. No human in the loop.
argument-hint: "[--here|-h] [--base <branch>] [--into <branch>] [--add|-a <list>] [--squash|--merge|--rebase] [--auto] [--fix <n>] [--no-review] [--defer-checks] <task criteria>"
---

`/my-command:task` plus the last mile: `/my-command:task` takes the criteria to an open PR; this command has that PR reviewed independently, gets it mergeable and green, merges it into `main`, and pulls the new `main` down. No human in the loop.

Input is the text in the `<command-args>` block above. Parse leading flags off the front; everything else is the **task criteria**, handed to `/my-command:task` verbatim.

**Announce at start**: the criteria, the merge method, whether the PR will be reviewed, and that this run will merge to `main` without asking again. Invoking `/my-command:god` is standing permission to merge this run's own PR.

<!-- include-block: shared/step-marker.md -->
**Open the first message of each step with `STEP <n>/<N>`.** Copy `<n>` from the `## Step` heading as written (`1.5` stays `1.5`, and `0` stays `0`). `<N>` is the number of `## Step` headings in this command. A command with no `## Step` headings writes no marker.
Every step you enter gets its marker, a fractional one such as `2.5` included. Write it once per entry, including a re-entry after a correction, and still name the step in prose.
<!-- /include-block -->

Inside T3 Code (this session can call `mcp__t3-code__*` tools), run `my-command-tools section t3-host` before the first step and follow it alongside this command.

## Flags

Forwarded to `/my-command:task` untouched: `--here` / `-h`, `--worktree <path>`, `--mc-worktree`, `--base <branch>` (the **cut point** — where the branch is cut from, and nothing else), `--add` / `-a <list>`.

**One exception to untouched: a `ticket` entry is rewritten to invoke `/my-command:ticket --yes`**, so an unattended run never hangs on a prompt. It does **not** reach `/my-command:ticket`'s `never` list, which refuses a forbidden transition whatever flags it is handed.

Always added to the `/my-command:task` invocation, whether or not you pass it: **`--sub`** — `/my-command:task` runs `/my-command:clean` + `/my-command:pr` inline by default, and an unattended run keeps that work off this conversation by giving the pair to one finisher subagent. The review is not part of that stage: Step 3.5 runs it from this session. Passing `--sub` / `-s` yourself is accepted and redundant. Add **`--defer-checks`** too: Step 8 checks this run's report, so `/my-command:task` does not check its own.

Owned here:

- `--into <branch>` — the **merge target**: the branch this run's PR is merged into, and the branch Step 7 pulls. **Independent of `--base`, and never inherited from it** — `--base` says where the branch was cut, `--into` says where it lands, and a run that wants both says both (`--base release/2.0 --into release/2.0`). Absent `--into` the merge target is the default branch, so every invocation written before this flag behaves exactly as it did. With `--into <branch>`: Step 4 conflict-tests against `<branch>`, retargets the PR onto it if `/my-command:pr` opened it elsewhere, Step 6 merges into it, and Step 7 pulls it.
- `--squash` (default) / `--merge` / `--rebase` — method handed to `gh pr merge`. Mutually exclusive.
- `--auto` — don't wait on CI. Enable auto-merge and finish; the `main` pull is skipped and the PR is reported as queued.
- `--fix <n>` — auto-repair rounds spent on red CI. Default `1`; `0` disables repair.
- `--no-review` — skip Step 3.5.
- `--defer-checks` — skip Step 8 and return as soon as the PR is merged and the merge target is pulled. The report gives the merge commit and says the claims and the deploy are not checked yet. Step 8.5 still runs. Set by a command that dispatches this run as one of its units and runs both checks itself, not typed.
- `--draft` / `-d` — **rejected**: a draft can't merge. Stop and say to use `/my-command:task -d` instead.
- Anything not a recognized flag is task criteria.

## Step 1 — Preconditions

**Never ask a question — this command runs unattended.** If any precondition below is unmet or unresolvable, error out and explain what is missing and why the run cannot proceed.

1. `my-command-tools doctor` — confirms `git` and `gh` are both available. Then `gh auth status` for authentication, which `doctor` doesn't check.
2. `my-command-tools state` — one call covers the rest: it errors if this isn't a git repo, and reports `branch` (the starting branch), `root` (the **main checkout path** — Step 7 pulls the merge target there, and by then `/my-command:task` may have torn down the worktree this started in), and `defaultBranch`. `main` below is shorthand for that.
   - **Resolve the merge target here, once**: `<branch>` from `--into` when it was given, the default branch otherwise. Steps 4, 6 and 7 all act on that one branch, and nothing else in the run reads `--into`.
   - When `worktree` is true, `root` is the worktree's root, not the main checkout. Resolve the main checkout separately in that case: `git rev-parse --path-format=absolute --git-common-dir`, minus `/.git`.
3. The criteria are specific enough to act on and no mutually exclusive flags conflict.

## Step 2 — Run `/my-command:task`

<!-- include-block: shared/batched-discovery.md -->
### Discovery runs as one batched pass

Whenever a phase of this command looks at more than one file:

1. **List every path, pattern, and probe first, then send them as parallel calls in one turn.** Read each file once, and pass every path to a single `git diff <base>...HEAD -- <path> <path> …`. `PreToolUse` gates refuse the serial, re-read, and per-item shapes and explain why when they do.
2. **After a compaction, continuation, or hand-off, `Read` every file the next edit pass will write, in one batch, before editing** (an `offset`/`limit` slice counts). `Edit` and `Write` reject a file this session has not read, and a summary or shell output does not count as a read. Re-running the rejected `Edit` cannot clear the error.
<!-- /include-block -->

**Decide which agent builds.** A run you typed, or one a command you typed invoked with the `Skill` tool, runs `/my-command:task` in this session. A run whose session was itself dispatched with the `Agent` tool, such as a ticket of `/my-command:dev` or a unit of `/my-command:manage`, gives `/my-command:task` to a fresh builder, as below. That keeps the review, the CI wait and the merge out of the context that built the change.

Invoke `/my-command:task` with **`--sub`** and `--defer-checks`, the forwarded flags, and the criteria; it owns the whole branch → implement → verify → `/my-command:clean` → `/my-command:pr` → teardown pipeline. Don't re-implement any of it here. The finisher subagent `--sub` dispatches runs `/my-command:clean` and `/my-command:pr` and nothing else; never add a review to its brief or to the `--add` list.

### A fresh builder, for a dispatched run

Skip this under `--here`. With no `Agent` tool, run `/my-command:task` in this session and say so in the report.

1. **Workspace.** Use the `--worktree <path>` this run was given. Otherwise run `my-command-tools worktree begin --branch <name> --bootstrap`, plus `--base <branch>` when given, with the branch name the criteria give or the one `/my-command:task` would choose. Step 8.5 removes a worktree made here.
2. **Dispatch** one `Agent` with `subagent_type: "mycommand-delegate"`, in the foreground. Its brief holds the line below, any lane this run was given, and the text of *The handoff note* with the request to end its report with that note:
   ```
   Run /my-command:task --worktree <path> --sub --defer-checks <forwarded flags> <the criteria, word for word>.
   Work through absolute paths under that worktree. Do not create a worktree and do not call EnterWorktree.
   ```
   Pass a *Start here* list in the criteria on unchanged.
3. **Read its note, not its work.** Do not open the files it changed to retrace the build. When a heading is missing, ask the same agent for it once with `SendMessage`.

<!-- include-block: shared/handoff-note.md -->
### The handoff note

An agent that takes over a branch gets this note and the branch, and none of the earlier conversation. Keep the note under 60 lines, with these headings in this order. Write `none` under an empty one and `not known` for a missing fact. Never guess one.

- **Where:** the branch, the worktree's absolute path, the base, the merge target, the PR's number and URL, and who removes the worktree.
- **Asked:** the criteria word for word, or the path of the file that holds them, and the paths this work must not touch.
- **Built, and why:** what changed, by file, and each decision with its reason, including an approach that was tried and dropped.
- **Proved:** each check that ran, its result, and the commit it ran on, taken from the command's output. Then what was not run.
- **Open:** what is left to do, known gaps, and each finding already rejected, with its reason.

Three rules go with it:

- **One owner at a time.** Whoever sends the note makes no edit, commit or push on that branch until the receiver has returned.
- **A check covers only the commit it ran on.** The receiver reports what it ran on the final commit apart from what the note says ran earlier.
- **The branch wins.** The note is a starting point. Where it and the code disagree, go by the code and say so in the report.
<!-- /include-block -->

Then, whoever built it:

- **`/my-command:task` reports no changes and no PR** (criteria already satisfied) → skip to Step 8. No PR, no merge, don't touch `main`.
- **Otherwise** capture the branch name, the PR number/URL, and any checkout of the branch it left standing from its report.

## Step 3 — Resolve the PR

Re-resolve from git rather than trusting the hand-off text: `gh pr view <branch> --json number,url,headRefName,baseRefName,state,isDraft,mergeable`.

- Only act on the PR whose `headRefName` is **this run's branch**. Never merge a PR this run did not create or update.
- Draft (a `--draft` slipped through an inner command) → `gh pr ready <number>` first.
- Already `MERGED` → skip to Step 7.

## Step 3.5 — Review the PR independently

Skip with `--no-review`. Otherwise run `/my-command:review` **inline in this session** with the `Skill` tool, never through the finisher or any other `Agent` call: `/my-command:review` dispatches a fresh `mycommand-reviewer` with the `Agent` tool, this session checks each finding, and a fresh agent applies the valid ones through `/my-command:fb`, starting from the handoff note. The finisher must not review or fix, because it just ran `/my-command:clean` and `/my-command:pr` on this branch, has no `Agent` tool, and runs on a cheaper model.

- **`/my-command:task` removed its worktree:** `/my-command:review --target <number>`, which makes its own worktree and removes it.
- **A checkout of the branch still stands** (`--here`, `--worktree <path>`, a T3 Code worktree): `/my-command:review --target <number> --worktree <that path>`, since git refuses a second checkout of one branch.
- Never pass `--here`: that makes this session its own reviewer.
- Add `--defer-checks` to either call, and end it with the commit `/my-command:task`'s full sweep passed on, so the reviewer does not repeat it.

`/my-command:review` settles both outcomes itself, so carry straight on to Step 4 when it hands back. If it could not run (no `Agent` tool here, or a refused checkout), do not review the PR yourself: carry on, and report the merge as **unreviewed** with the reason.

## Step 4 — Make it mergeable (`/my-command:mc` on conflict)

**Point the PR at the merge target first.** Step 3 already read `baseRefName`; when it is not the merge target, retarget the PR with `gh pr edit <number> --base <merge target>` in its own call before anything below. `/my-command:pr` opens every PR against the default branch by design and is left untouched as the PR wrapper, so under `--into` this is the step that makes the PR's base true. It has to run before `/my-command:mc`, which resolves a branch's base from that same open PR. A PR already based on the merge target is left alone.

The merge target may have moved while `/my-command:task` worked. Test **locally** — `git fetch origin`, then `git merge-tree --write-tree <merge target> <branch>`; GitHub's `mergeable` is lazy and reports `UNKNOWN` for a fresh branch.

- **No conflict** → Step 5.
- **Conflict** → run **`/my-command:mc -t <branch>`**. If it puts the branch in its 🔴 "needs human" list, **stop**: report the branch, the files, and why, and leave the PR open. That is the one failure this command cannot drive through.
- After a successful `/my-command:mc` the branch has new commits, so Step 5 waits on the new CI run, not the stale one.

## Step 5 — Get it green

- **`--auto`** → when `gh pr checks <number> --required` lists a check that runs the repo's tests, skip the wait; Step 6 hands the merge to GitHub, which holds it until that check passes. With no such required check GitHub would merge at once, so take the wait below.
- **Otherwise** → `gh pr checks <number> --watch --fail-fast`. `no checks reported` just after a push can mean CI has not started: read the repo's CI configuration before taking it for no CI.
- **No CI that runs the repo's tests** → the pass is a full local sweep on the PR's exact head commit. Reuse `/my-command:task`'s or `/my-command:review`'s when it ran on that commit. Otherwise run one: `my-command-tools worktree begin --branch <branch> --existing --bootstrap` (or the checkout still standing), `my-command-tools verify --cwd <path> --background`, block on the wait it returns, then `my-command-tools worktree end --branch <branch>` for a worktree made here. A failing sweep takes the red path below.
- **Inside T3 Code, as the thread's run** → `watch_pull_request` with `until: "merged"` replaces the `--watch`, and the turn ends there. The wake that reports passed required checks is the pass; one that reports a failed check starts the red path below. A `/my-command:god` dispatched as a subagent keeps `--watch`.
- **Never wait by sleeping.** `--watch` is the wait — a foreground `sleep` is blocked by the harness, and so is polling with `sleep N && gh pr checks …`. If a condition needs waiting on outside `--watch`, use the `Monitor` tool with an until-loop.

<!-- include-block: shared/full-sweep.md -->
**One full sweep per change.** A full sweep is `my-command-tools verify` with no `--only`.

- **While changing code, run only the tests that cover the change:** the test runner on those files, plus the type check where the repo has one. Check a risky change, or a bug that is hard to reproduce, as much as it needs.
- **Reuse a passing sweep while the code it ran on is unchanged.** Note the commit it passed on and name it in the report. Comment-only edits from `/my-command:clean` do not call for another before the PR.
- **Once the branch has an open PR, CI does the full run.** After review fixes or a CI repair, run the targeted tests and push. That needs PR checks that run the repo's tests, so read its CI configuration rather than assuming. Where there are none, run one full sweep after the last fix.
<!-- /include-block -->

Red, with repair budget (`--fix <n>`, default `1`) left:

1. Collect the failure: `gh pr checks <number>` for which check, `gh run view <run-id> --log-failed` for why.
2. Spend a round on a fresh `Agent` with `subagent_type: "mycommand-delegate"`. Its brief is the handoff note, brought up to date, and **`Run /my-command:fb -t <branch> --defer-checks <the failing check, the error, and what needs to change>`**. Where a checkout of the branch still stands, `--worktree <path>` replaces `-t <branch>`, with the line that forbids making or entering a worktree. With no `Agent` tool, run that `/my-command:fb` in this session.
3. Re-run the wait; decrement the budget.

Budget exhausted with CI still red → **stop**: report the failing checks and rounds spent, leave the PR open. Never merge a red PR; never reach for `--admin`.

## Step 6 — Merge into the merge target

Merge through GitHub so branch protection is honored — never push to the merge target directly. `gh pr merge` merges the PR into its own base, and Step 4 has already made that base the merge target, so the merge command itself takes no extra flag:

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


- `--auto` → `gh pr merge <number> --<method> --auto`; record as **queued**.
- Otherwise → `gh pr merge <number> --<method>`; record as **merged**.
  - Rejected for pending required checks → re-run the same command **with `--auto`** and record as queued.
  - Rejected as **not mergeable** (the merge target moved) → back to Step 4 once, then retry. Twice in a row means a human is needed — stop and report.
- Then delete the merged branch, in its own call: `my-command-tools cleanup --branch <branch>`, which settles the local and remote halves together. Skip it for a **queued** PR — nothing has landed yet. `local.reason: "checked-out"` is expected while a worktree holds the branch: leave both for Step 8.5, because later steps still need the checkout.

## Step 7 — Pull the merge target

Skip for a **queued** PR — nothing has landed; say so in the report instead.

In the **main checkout** recorded in Step 1 (never a worktree), acting on the merge target resolved in Step 1 — the default branch, or `<branch>` under `--into`:

1. `git checkout <merge target>`
2. `git pull --ff-only origin <merge target>` — if the fast-forward fails, stop and report; the local merge target has diverged and needs a human.
3. `git fetch --prune`. Step 6's `cleanup` already reported both halves; re-run it here only if it was skipped, and never reach for `git branch -d`/`-D` by hand — a squash merge makes `-d` refuse and the verb is what tells the two cases apart.

Under `--here` this leaves you on the merge target rather than the branch you started on — that branch is merged and deleted. Say so in the report.

## Step 8 — Check the report's claims and the deploy

**Skip this step with `--defer-checks`.** Otherwise it runs for every outcome once Step 2 has started: merged, queued, stopped, or no change.

**First draft the report** Step 9 describes, and save it with `Write` as `~/.my-command/claims/<repo>-<PR number, or the branch with - for />.md`. Leave the deploy and Step 8.5's worktree out of the draft, and call nothing live in it.

### The claims

<!-- include-block: shared/claim-check.md -->
**A report's claims are checked once, by an agent that took no part.** It did not write, prepare or review the change, and it reads a record of what the run's calls returned.

1. `my-command-tools claims record` makes a private folder and prints its `dir` and a `brief`. Give it `--report <draft file>` for this run, which it removes from the claims folder once recorded, or `--unit <agent id>` for a run this session dispatched.
2. Dispatch one fresh `Agent` with `subagent_type: "mycommand-grader"` and that `brief` word for word. Add no opinion, summary or hint.
3. For each item under `unsupported`, run the check that settles it, take the claim out, or reword it to what the record shows. A guess is marked as a guess. This is the only round: afterwards the report gains nothing but the results of those checks.
4. **`codeWrong: true` says the change itself is wrong.** Open the quoted evidence first. When it holds, the report says so near the top, in plain words.
5. `my-command-tools claims end --dir <dir>` deletes the folder.

The report says how many claims were checked and how many were corrected. **When the check cannot run** (no `Agent` tool, no `mycommand-grader` installed, a verb that refuses, no JSON in the reply), it says the claims were not checked, and why. The check never blocks or undoes a merge.
<!-- /include-block -->

When merged code is wrong, the report also gives a command to copy. Never start it yourself:

```text
/my-command:god Reproduce this first: <the claim>. Evidence: <the quote, and what it shows>. If you can't reproduce it, change nothing and report that. Otherwise fix the cause, and add a test that fails without the fix.
```

### The deploy

Skip it in one line for a queued PR, or when nothing merged. Otherwise send `my-command-tools deploy-check --pr <number> --cwd <main checkout>` as one foreground call with `timeout: 400000`. The deploy has been running since the merge, and the limit is five minutes after the merge, so the time the claim check took already counts. Report its `status` from its own output:

- **`passed`** → name the workflow. Only this, and `replaced` with `live: true`, let the report call the change live. `alsoFailed` names a job that failed beside a good deploy: report it.
- **`failed`** → name the `failedStep` and link the run. Read the log for the cause, and leave the fix to me: never change a secret or a repository setting, and never re-run the deploy.
- **`replaced`** → name the newer deploy in `by`, which contains this commit, and whether it passed.
- **`running`** → still running at the limit. Link it and move on.
- **`none`** → one line with its `reason`.
- **`unknown`**, or the verb fails → the deploy was not checked, and why.

`matched` names what the verb took for the deploy. When that is not one, or the workflow that deploys is not named for it, run the call once more with `--workflow <file>`, or report the deploy as not checked.

## Step 8.5 — Remove this run's worktree

This is the last action before the report, because the session may be running inside the folder it removes. Finish every other call first, `unwatch_pull_request` included. Take the first case that fits, and name it in the report:

1. **It came in with `--worktree <path>`** → it stays, because the command that made it removes it.
2. **Nothing merged** (queued for auto-merge, stopped before the merge, or no change) → the worktree stays, with one exception. When this run made it in Step 2 and the builder changed nothing, so `my-command-tools state --cwd <path> --base <cut point>` reports `hasWork: false` and `git -C <path> status --porcelain` prints nothing, remove it from the main checkout, each in its own call: `my-command-tools worktree end --branch <branch> --force`, then `my-command-tools cleanup --branch <branch> --base <cut point> --keep-remote`. The branch was never pushed, and left behind it blocks the next run of the same ticket.
3. **No worktree holds the branch** in `git worktree list`: `/my-command:task` removed its own, or this was `--here` in the main checkout → nothing to remove.
4. **Otherwise remove it**, a T3 Code worktree included, and also when another command started this run. Send this as **one** Bash call, since the session's own folder is gone once the first command returns:

   ```bash
   cd <main checkout> && my-command-tools worktree end --branch <branch> && my-command-tools cleanup --branch <branch> --keep-remote
   ```

   `worktree end` stops what still runs out of the worktree, such as a dev server, and leaves this session running. It accepts a branch GitHub already deleted when `HEAD` is the merged PR's final commit. `cleanup` then deletes the local branch; Step 6 settled the remote one.

**A refusal is final:** uncommitted changes, a later commit, or a PR it could not read. The worktree stays, and the report gives its path and the verb's reason. Never add `--force` outside case 2's exception.

A command that started this run carries on from the main checkout. Its next Bash call can be refused once because the folder no longer exists: send it again.

## Step 9 — Report

One concise summary. <!-- include: shared/text-only-turn.md -->Deliver that report in this run's **closing turn** — the terminal step below — rather than alongside the tool call that precedes it.<!-- /include --> It covers: branch and PR number/URL; the merge target, named, and whether the PR had to be retargeted onto it; what `/my-command:review` found, what was applied, and each rejected finding with its reason (or clean, skipped, or **unreviewed** and why); whether `/my-command:mc` ran and on which files; CI green first try or the repair rounds spent, or, with no CI, the commit the full local sweep passed on; `/my-command:task`'s verify verdict with its tier and round count, or that verify was skipped, and **merged red** when a red verdict merged, since the verdict is advisory and CI alone decides the merge; how many claims were checked and corrected, or that they were not checked and why; the deploy; the worktree, as removed or as still standing with its path and the Step 8.5 case that kept it, and for a removed T3 Code worktree, that another message in this thread can bring the folder and the branch back; and the outcome — ✅ merged into the merge target and pulled, ⏳ queued for auto-merge, or 🔴 stopped with the reason and the PR left open. On a no-change run: no PR was opened, and what established that.

## Notes

- **No human in the loop is the point.** Never stop to confirm anything you have a defined path for — including the merge. Do stop for the four things with no safe automatic answer: an unresolvable `/my-command:mc` conflict, CI still red after the repair budget, a diverged local merge target, and a PR that isn't this run's.
- **`/my-command:task` owns the branch, the commits, the PR, and the teardown of a worktree it made.** This command adds only the last mile — never implement or commit here, and remove a worktree only in Step 8.5.
- Never commit or push to the merge target directly, never use `--admin`, never force-push.
- <!-- include: shared/approval-own-call.md -->**A command that may need approval goes in its own Bash call** — `git fetch`, `git config`, and, as a narrow exception to the general rule to chain dependent mutations, branch-lifecycle operations such as checkout/switch, pull, remote-branch inspection, and local branch deletion. Folding one into an `&&` chain escalates approval to the whole compound command and costs a turn plus a retry. Put status output, pipes, and follow-up verification in separate read-only calls.<!-- /include -->
- <!-- include: shared/classifier-refusal.md -->A classifier refusal is not evidence that repository protections should be weakened. Inspect the refused command first; when the intended operation is safe and the refusal looks incidental to the command's shape — an over-broad chain, pipe, or extra flag — retry only the smallest exact command, never an allowlisted Bash pattern or a permission-settings change. **The remedy is always the command's form, and the two common refused shapes each have one:** a chained read-only probe (`head <file>; ls -l <dir>`) is refused as one command and succeeds when reissued as the single bare command you actually needed, so drop the chain rather than the intent — and where the probe was reading a file, `Read` answers it with no shell to judge; a heredoc composing a file is refused wholesale inside an isolated worktree, which is exactly where these runs work, so compose it with `Write` and change it with `Edit` instead of reaching for a quoting trick. **One refusal in this family is correct and stays correct:** a probe that names a `.env` file is refused because of the file, not the shape, and no smaller form of it is the fix — never rewrite it, never allowlist it, and never work around it. If you need a value from `.env`, ask me to run the command myself with `! <command>`.<!-- /include -->
- <!-- include: shared/refusal-final.md -->A refusal of a **PR merge or a remote-ref deletion is final.** Surface it to the human and carry on with the rest of the work. Re-expressing the same operation is refused for the same reason and costs a second turn: `gh api -X PUT .../pulls/N/merge` is `gh pr merge`, and `gh api --method DELETE .../git/refs/heads/...` is `git push origin --delete`, so neither is a narrow retry — nor is re-running one under `GH_TOKEN=...`.<!-- /include --> Step 6 is where this fires: `gh pr merge`, and the remote half of `my-command-tools cleanup`.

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
