---
description: >
  Merge each branch's own PR base branch into it (or a single target/current branch),
  resolve every merge conflict one by one, and push to origin. Invoke on /my-command:mc.
  Default: every open PR in this repo, each merged with its own base — stacked PRs
  included. --here / -h: only the current branch. --target / -t <branch>: only the
  named branch, in an isolated worktree.
argument-hint: "[--here | -h] [--target | -t <branch>]"
allowed-tools: Bash(git:*), Bash(gh:*), Bash(my-command-tools:*), Read, Edit, Write
---

# mc — Merge each branch's PR base & resolve conflicts

**Announce at start** which mode you are running (all PRs / here / target `<branch>`).

<!-- include-block: shared/step-marker.md -->
**Open the first message of each step with `STEP <n>/<N>`.** Copy `<n>` from the `## Step` heading as written (`1.5` stays `1.5`, and `0` stays `0`). `<N>` is the number of `## Step` headings in this command. A command with no `## Step` headings writes no marker.
Every step you enter gets its marker, a fractional one such as `2.5` included. Write it once per entry, including a re-entry after a correction, and still name the step in prose.
<!-- /include-block -->

## Argument parsing

Parse `$ARGUMENTS`:

- `--here` or `-h` → **HERE mode**: operate only on the currently checked-out branch.
- `--target <branch>` or `-t <branch>` → **TARGET mode**: operate only on `<branch>`, in an
  **isolated worktree** — the current checkout is never touched.
- Neither → **ALL mode** (default): operate on **every** same-repo open PR, whatever branch
  each one bases off.

`--here` and `--target` are mutually exclusive — if both are given, stop and ask which one.

**No mode takes a base branch, because the base is never yours to choose** — it is a fact
about each branch's own open PR, resolved per branch by the section below. A flag that
overrode it would merge a branch with something its PR will never be diffed against
(ADR 0033).

## Resolving the branch to merge in

**`BASE` is a property of each branch, not of the repo.** Resolve it once per branch, from
that branch's own open PR, and never assume the default branch:

```bash
gh pr list --state open --head <branch> --json baseRefName --limit 1
```

- **A `baseRefName` came back** → that is this branch's `BASE`. For a stacked PR it is
  another feature branch, and that feature branch is what gets merged in.
- **Empty list** (no open PR for `<branch>`) → fall back to `MAIN`, the repo's
  `defaultBranch` from the preconditions. That is the only case where the default branch is
  the right answer by default.

Merging anything other than a branch's own base is the bug this rule exists to prevent: a PR
stacked on `feat/x` that gets the default branch merged into it conflicts against changes
that were never in its base, and the resolution work is thrown away when the stack lands.
Whenever the text below says `BASE` or `origin/<BASE>`, it means the value resolved here for
the branch currently being processed — a different value per branch in ALL mode.

**Announce each branch's resolved `BASE` and where it came from** (its PR, or the
default-branch fallback) before merging it, so a wrong base is visible before the merge is.

## Preconditions (do these once, up front)

1. `my-command-tools state` — it errors if you are not inside a git repo, and one call
   settles the preconditions that follow. Read `branch` as `START_BRANCH` (the branch to
   return to at the end), `defaultBranch` as `MAIN` — the **fallback** base, not the base —
   and `changes` for the clean-tree check below.
2. **Working tree must be clean — HERE and ALL modes only.** Both `changes.tracked` and
   `changes.untracked` must be empty. **TARGET mode skips this check**: it merges inside its
   own worktree and never moves this checkout's `HEAD`, so uncommitted work here is none of
   its business — leave it exactly as it is. For HERE and ALL, if there is uncommitted
   work, first check for an in-progress merge before stopping: if `.git/MERGE_HEAD` exists,
   a prior merge was interrupted before completing or aborting. Read `.git/MERGE_MSG` to see
   what was being merged. If that pending merge is **exactly the operation this invocation
   would perform** (HERE mode with this branch's resolved `BASE` merging into the current
   branch — resolve it first and compare against that, not against `main`), **finish it** —
   resolve the remaining conflicts per
   the per-branch loop below (steps 4–7) rather than aborting; aborting would discard partial
   resolution already staged. Only if the pending merge is unrelated, or there is dirty work
   with no `MERGE_HEAD`, stop and tell the user to commit or stash first — do **not** stash or
   abort on their behalf.
   - TARGET mode's equivalent recovery lives in its worktree, not here — see
     "TARGET mode workspace" below.
3. Everything below uses `MAIN` for the `defaultBranch` from step 1, and `BASE` for the
   branch resolved from the *current* branch's own open PR. `MAIN` is only ever the
   fallback `BASE`, never the thing every branch merges.
4. Update remotes: `git fetch --all --prune`. This is unconditional and mode-independent —
   every `BASE` a branch resolves to is read through `origin/<BASE>`, so they all need the
   fetch.
5. **Fast-forward local `MAIN` only when a resolved `BASE` actually is `MAIN`, and only in
   HERE and ALL modes.** Resolve the bases first (see the section above), then:
   - No branch in this run resolved to `MAIN` → **skip this entirely.** Checking out and
     pulling the default branch does nothing for a stack of feature branches, and it moves
     the user's `HEAD` for no reason.
   - At least one did → `git checkout MAIN` in its own call, then
     `git pull --ff-only origin MAIN`. If the fast-forward fails, stop and report — local
     `MAIN` has diverged and needs a human. That failure blocks only the branches whose
     `BASE` is `MAIN`; a branch stacked on a feature branch is unaffected, so carry on with
     the rest.
   - **A non-default `BASE` is never fast-forwarded into a local branch.** Merge
     `origin/<BASE>` directly; there is nothing to check out and nothing to pull.
   - **TARGET mode does none of this.** `worktree begin` fetches for you, and the merge there
     uses `origin/<BASE>` directly, so there is no reason to check out or move any branch in
     the user's checkout.

## Building the branch list

- **HERE mode** → the single branch = `START_BRANCH` (must not be `MAIN`; if it is, stop).
- **TARGET mode** → the single branch = the provided `<branch>`. Verify it exists
  (`git rev-parse --verify <branch>` or `origin/<branch>`); if neither has it, stop and
  report. Do **not** create a local tracking branch by hand — the worktree setup below
  checks the branch out for you.
- **ALL mode** → list **every** open PR in this repo and read each one's base off the same
  call — no `--base` filter:
  `gh pr list --state open --json number,headRefName,baseRefName,headRepositoryOwner,isCrossRepository,title --limit 200`
  - **Do not pass `--base main`** (or any `--base`). That filter silently dropped every PR
    stacked on another feature branch, so a whole stack went un-merged and the run reported
    success. Every open PR is in scope; the base varies per PR rather than selecting them.
  - **Skip cross-repo / fork PRs** (`isCrossRepository == true`) — you cannot push to a fork.
    Collect their branch names and report them as skipped at the end.
  - The branch list = the `headRefName` of each remaining PR, **paired with that PR's own
    `baseRefName` as its `BASE`.** This call already answers the resolution above for every
    branch in ALL mode, so do not re-query per branch — carry the pairs through the loop.
  - **Merge order follows the stack.** When one listed PR's `baseRefName` is another listed
    PR's `headRefName`, merge the lower branch first, so the upper one merges a base that
    already carries what just landed below it. A cycle is not a stack — report it and merge
    those branches in listed order.

## TARGET mode workspace

TARGET mode never checks `<branch>` out in the current tree. It gets its own worktree, so a
dirty working tree, an unrelated in-progress merge, or a branch you are mid-edit on all stay
untouched, and `HEAD` here never moves.

Resolve `<branch>`'s `BASE` from its own open PR before merging anything — TARGET mode is
where the stacked-PR case shows up most, because a single named branch gives no hint that it
sits on another feature branch. The merge inside the worktree is `origin/<BASE>`, so the
worktree needs no local copy of the base branch either.

1. `my-command-tools worktree begin --branch <branch> --existing --bootstrap`. It fetches
   first, then checks out that **existing** branch into a worktree and reports the `path`.
   `--existing` is what makes this safe: without it the verb would create a new branch,
   silently abandoning the work already on `<branch>` — the very work you are merging into.
2. **Do not enter the worktree.** Work through absolute paths under the reported `path`:
   `git -C <path> …` for every git call in the loop below, and absolute paths for `Read`
   and `Edit` on conflicted files. `/my-command:mc` is frequently invoked as a step inside another
   workflow (`/my-command:merge-deps`, `/my-command:god`); relocating the whole session into a worktree would move
   the ground under that caller.
3. **If the verb refuses because the path or branch is already taken** (`worktree path
   already exists`, or git reporting `<branch>` already checked out), do not retry it.
   Inspect `my-command-tools worktree list`, validate the reported owner path and branch,
   and use that existing checkout when it is this run's target — a leftover from an
   interrupted run is yours to finish. A live owner belonging to another session is a stop,
   not a reason to force or remove it. If the list shows nothing holding it, the registration
   is stale: `git worktree prune` and retry once.
4. **Finish an interrupted merge rather than restarting it.** If `<path>/.git/MERGE_HEAD`
   exists, a previous TARGET run stopped mid-merge. Read `<path>/.git/MERGE_MSG`; if it is
   `origin/<BASE>` merging into `<branch>` — the operation this invocation would perform —
   resolve
   the remaining conflicts per steps 4–7 below instead of aborting, since aborting discards
   resolution already staged. If it is anything else, stop and report the path.

## Per-branch merge loop

<!-- include-block: shared/merge-command-forms.md -->
### Merge command forms

The merge steps are where this pipeline's failed shell calls concentrate, and almost every one is a rejected merge re-issued verbatim. Read the error text and branch on it; never send the same call twice.

- **Merge only on a passing full run that covers the exact commit being merged:** green PR checks that run the repo's tests, or, where the repo has none, a passing `my-command-tools verify` on that commit. A merge from the base or a late fix makes a new commit, so an earlier run no longer covers it.
- **After the last push and before the merge, run `my-command-tools evidence <number>` once.** GitHub lists a PR's `verification` artifact only while it is attached to the head commit, and this moves it there. It uploads nothing, writes nothing when the artifact is in place, and exits 0 either way. A `warning` goes in the report and never holds up the merge. Never post the evidence by hand instead.
- **Merging a PR into the default branch** is `gh pr merge <number> --<method>`, issued **once**, and **never with `--delete-branch`**. That flag runs a local branch cleanup after the merge, which fails with `fatal: '<default>' is already used by worktree at …` on any device that keeps the default branch checked out — so the merge lands and the call still exits 1, reporting a failure for work that succeeded. Delete the branch as its own step instead — see the cleanup bullet below. Its rejections are states, not usage errors:
  - `Merge already in progress`, or a failing `mergePullRequest` GraphQL call — GitHub accepted a merge and is still processing it. **Do not re-issue it.** Read the outcome instead: `my-command-tools prs view <number>`, whose result already carries `state`, `mergedAt`, and `mergeStateStatus`. `MERGED` is success, and the run continues at its next step. Only a PR that settles back to `OPEN` is merged again, and then once.
  - Pending required checks — a wait, not a refusal. Re-issue the identical command **with `--auto`** and record the PR as queued.
  - `not mergeable`, `BLOCKED`, or `BEHIND` — the default branch moved. Run `/my-command:mc -t <branch>`, then retry the merge once.
  - Never reach for `--admin`, `gh api -X PUT .../merge`, or a `GH_TOKEN=` re-run to get past any of these.
- **Deleting a branch once its PR is merged** is `my-command-tools cleanup --branch <branch>`, and it replaces composing the local and remote deletions by hand. It settles both halves from the PR rather than from git's answer, which is what makes the two recurring post-merge errors unreachable rather than merely explained: a squash merge leaves no shared history, so `git branch -d` calls the branch unmerged and the verb deletes it on the PR's evidence instead; GitHub's auto-delete setting takes the remote ref at merge time, so the verb asks `git ls-remote` first and reports `already-absent` as an outcome rather than pushing a delete that exits 1. Its answer names both halves — read `local.reason` and `remote.reason` and move on. `local.reason: "not-merged"` is the one refusal that means something: no merged PR was found and the branch's commits exist nowhere else, so escalating to `git branch -D` by hand would discard them. `--keep-remote` and `--keep-local` skip a half deliberately. A worktree still holding the branch reports `checked-out` with the path; `my-command-tools worktree end --branch <branch>` removes that first.
- **Merging the default branch into a branch** addresses a worktree by path rather than by changing directory: `git -C <path> merge --no-edit origin/main`, `git -C <path> diff --name-only --diff-filter=U`, `git -C <path> push origin HEAD`, then `my-command-tools evidence <branch>`. Never `cd <dir> && git …`: a worktree session is rarely where that path resolves (ADR 0026). The toolkit takes the path as a flag for the same reason: `my-command-tools verify --cwd <path>`.
- A refusal that comes from the harness rather than from `gh` is final. Surface it and carry on with the rest of the run.
<!-- /include-block -->

For **each** branch in the list, do the following. Keep going even if one branch needs a
human — collect it and move on; never leave a branch mid-merge.

In TARGET mode there is exactly one branch and it is already checked out in the worktree, so
replace step 1 with `git -C <path> merge --ff-only origin/<branch>` and prefix every git call
below with `-C <path>`. The worktree checks out the
local branch, which can sit behind `origin/<branch>`; merging the base onto it would build on
a stale tip. If the fast-forward fails because the branch diverged from its remote, stop and
report it rather than merging. HERE and ALL modes run the
steps as written, in the current checkout.

0. Resolve this branch's `BASE` — from the `baseRefName` the ALL-mode listing already
   returned, or with the per-branch `gh pr list --head <branch>` call above in HERE and
   TARGET modes — and say which base you resolved and how. `MAIN` is the fallback for a
   branch with no open PR, never the assumption.
1. `git checkout <branch>` then `git pull --ff-only origin <branch>` (skip the pull if the
   branch has no upstream yet).
2. Merge the resolved base in: `git merge --no-edit origin/<BASE>` — or, in TARGET mode,
   `git -C <path> merge --no-edit origin/<BASE>`. Reading the base through `origin/` is what
   makes a non-default base work at all: there may be no local branch for it, and it needs no
   fast-forwarded local copy, so the user's checkout is left alone either way. The forms in
   the block above are written with `origin/main` because that is the common case — substitute
   `origin/<BASE>`; the addressing they demonstrate (`git -C <path>`, never `cd`) is what
   matters. Conflict markers then read `>>>>>>> origin/<BASE>` for the incoming side.
3. **If the merge succeeds cleanly** (exit 0, no conflicts) → go to step 6 (push).
4. **If there are conflicts** (`git merge` exits non-zero), resolve them **one file at a time**:
   - List conflicts: `git diff --name-only --diff-filter=U`.
   - For each conflicted file, `Read` it, understand **both** sides (`<<<<<<< HEAD` is the PR
     branch, `>>>>>>> origin/<BASE>` is the incoming base — `origin/main` only when `MAIN` is
     what this branch resolved to, and `origin/feat/…` for a stacked PR), and edit to a
     correct combined result. In TARGET mode read and edit the copy **under `<path>`**, never
     the same file in the original checkout:
     - When the two sides touch **independent** things (e.g. different imports, unrelated
       list entries, separate functions), **keep both**.
     - When they edit the **same** logic, reconcile them so the intent of *both* changes
       survives — do not blindly pick one side. Re-derive the correct code from context.
     - For generated / lock files (`package-lock.json`, `pnpm-lock.yaml`, `yarn.lock`,
       `*.snap`), prefer regenerating over hand-merging: take the incoming base's version,
       then re-run
       the generator (e.g. `npm install`) if the toolchain is available; otherwise flag it.
     - **Machine-generated index/listing files** (e.g. okq-generated `docs/**/index.md`)
       that conflict `AA`/`UU` on both sides are regeneration noise, not content: check
       the repo's `scripts/` for a dedicated resolver (e.g.
       `scripts/resolve-okq-index-conflicts.sh`) and use it; otherwise resolve each one
       wholesale to one side (`git checkout --theirs <file> && git add <file>`) and re-run
       the generator before committing — never hand-merge the markers.
     - Never commit a `package.json` resolution with a stale lockfile — regenerate the
       lockfile (e.g. `pnpm install --lockfile-only`) and stage it in the same merge commit.
   - Remove all conflict markers, then `git add <file>`.
   - A conflict you genuinely cannot resolve with confidence (ambiguous business logic,
     data loss either way): **do not guess**. `git merge --abort`, record the branch +
     file + why in a "needs human" list, and move to the next branch.
5. Once every conflict is staged: `git commit --no-edit` to complete the merge commit.
6. **Sanity check before pushing** (best effort): `my-command-tools verify --only check,typecheck`
   — or whatever subset of the repo's gates is fast. It reports a bounded log for each
   failure, and `missing` for any gate this repo doesn't have. Don't block on a
   pre-existing failure — only bail if *your* merge resolution introduced it. In TARGET mode
   name the checkout with the flag rather than changing directory —
   `my-command-tools verify --cwd <path> --only check,typecheck` — because `cd <path> && …`
   resolves against wherever this session actually is and grades the wrong checkout, or fails
   outright. A fresh worktree has no `node_modules`, so treat a gate that fails on missing
   dependencies or generated modules as un-bootstrapped environment, not as your conflict
   resolution — the sanity check is best effort, so record it as skipped rather than
   installing a whole toolchain to satisfy it. When verify reports no recognized verification
   gate to run, that is not a pass: fall back to the repository's own documented gates, such
   as its test command (`mvn clean test`, `cargo test`, …), because a clean textual merge can
   still combine the two sides into code that fails.
7. Push: `git push origin HEAD`. If it's a brand-new branch upstream, `git push -u origin HEAD`.
8. Run `my-command-tools evidence <branch>`, which keeps the PR's `verification` artifact attached
   to its newest commit. It exits 0 when there is no PR or no artifact. A `warning` goes in the
   summary and changes nothing else.

## Finish

1. **HERE and ALL modes:** return to the starting branch: `git checkout $START_BRANCH`.
   **TARGET mode:** nothing to return to — `HEAD` never moved. Instead, tear the worktree
   down: `my-command-tools worktree end --branch <branch>`, run from outside `<path>`. The
   verb re-verifies that `HEAD` reached origin before removing, so a refusal means the merge
   commit is not pushed — push it and repeat step 8 above rather than passing `--force`. Tear down on **every** exit
   path, including the unresolved-conflict one: after `git merge --abort` the worktree holds
   nothing this run authored, just a clean checkout of `<branch>`. If removal refuses there —
   `<branch>` carried unpushed commits before this run — that is the user's work, not yours
   to force away: leave the worktree in place and report its path.
2. Report a concise summary. **Name the base each branch was merged with**, `<branch> ←
   <BASE>`, and mark the ones that fell back to `MAIN` for want of an open PR — a summary that
   only says "merged main" cannot be checked against the stack it claims to have merged:
   - ✅ branches merged cleanly and pushed
   - 🟡 branches that had conflicts you resolved and pushed (name the files you touched)
   - 🔴 branches left for a human (fork PRs, diverged local `MAIN`, or unresolved conflicts)
     + the reason
3. Never mark the task complete if any branch is in the 🔴 list without saying so explicitly.
4. <!-- include: shared/text-only-turn.md -->Deliver that report in this run's **closing turn** — the terminal step below — rather than alongside the tool call that precedes it.<!-- /include -->

## Rules

- To pre-check which branches conflict, test locally with
  `git merge-tree --write-tree origin/<BASE> <branch>`, using the base that branch's own PR
  names — a pre-check against the default branch answers a question nobody asked for a
  stacked PR, reporting conflicts the real merge will not produce and missing the ones it
  will. `origin/<BASE>` also keeps the pre-check working with no local copy of the base and
  no fast-forward. Do **not** trust GitHub's `mergeable`/`mergeStateStatus`: it is computed
  lazily and reports `UNKNOWN` for recently pushed or freshly created PRs.

- **The base is read, never chosen.** It comes from `gh pr list --state open --head <branch>
  --json baseRefName`, and the only substitute is `MAIN` for a branch with no open PR. Do not
  infer it from the branch name, from what the last branch resolved to, or from the repo's
  default.
- **TARGET mode must not mutate the current checkout.** No `git checkout`, no fast-forward of
  local `MAIN` or of any base branch, no stashing. Running `git checkout <branch>` in TARGET
  mode means you have lost the worktree — go back and use `git -C <path>`.
- Never leave a TARGET worktree behind on a path that succeeded. The only worktree that
  survives the run is one `worktree end` explicitly refused to remove, and you must report
  that path.
- Never force-push. Never rewrite existing history — merges only.
- Never resolve a conflict by discarding a side's intent just to make it compile.
- Never stash, reset --hard, or delete the user's uncommitted work.
- One branch failing must not abort the others (ALL mode processes every branch).
- `$ARGUMENTS` holds the flags; treat anything after `-t`/`--target` as the branch name.
- <!-- include: shared/approval-own-call.md -->**A command that may need approval goes in its own Bash call** — `git fetch`, `git config`, and, as a narrow exception to the general rule to chain dependent mutations, branch-lifecycle operations such as checkout/switch, pull, remote-branch inspection, and local branch deletion. Folding one into an `&&` chain escalates approval to the whole compound command and costs a turn plus a retry. Put status output, pipes, and follow-up verification in separate read-only calls.<!-- /include -->
- <!-- include: shared/classifier-refusal.md -->A classifier refusal is not evidence that repository protections should be weakened. Inspect the refused command first; when the intended operation is safe and the refusal looks incidental to the command's shape — an over-broad chain, pipe, or extra flag — retry only the smallest exact command, never an allowlisted Bash pattern or a permission-settings change. **The remedy is always the command's form, and the two common refused shapes each have one:** a chained read-only probe (`head <file>; ls -l <dir>`) is refused as one command and succeeds when reissued as the single bare command you actually needed, so drop the chain rather than the intent — and where the probe was reading a file, `Read` answers it with no shell to judge; a heredoc composing a file is refused wholesale inside an isolated worktree, which is exactly where these runs work, so compose it with `Write` and change it with `Edit` instead of reaching for a quoting trick. **One refusal in this family is correct and stays correct:** a probe that names a `.env` file is refused because of the file, not the shape, and no smaller form of it is the fix — never rewrite it, never allowlist it, and never work around it. If you need a value from `.env`, ask me to run the command myself with `! <command>`.<!-- /include -->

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
