---
description: >
  Batch-merge open non-draft Dependabot PRs into main, one by one. For each, first run
  /my-command:mc -t <branch> to merge main in and resolve conflicts, verify in an isolated worktree,
  then merge into main and clean the worktree. Invoke on /my-command:merge-deps.
argument-hint: "[--label <name>] [--squash | --merge | --rebase] [--auto] [--dry-run | -n]"
allowed-tools: Bash, Read, Edit, Write
---

# merge-deps — Batch-merge Dependabot PRs

Merge every open, non-draft dependency PR (Dependabot) into `main`, one at a time:
`/my-command:mc` it up to date with `main`, verify it green in an isolated worktree, then merge
through GitHub so branch protection is respected. Worktrees are cleaned up as you go.

**Announce at start** the label filter, merge method, and whether this is a dry run.

<!-- include-block: shared/step-marker.md -->
**Open the first message of each step with `STEP <n>/<N>`.** Copy `<n>` from the `## Step` heading as written (`1.5` stays `1.5`, and `0` stays `0`). `<N>` is the number of `## Step` headings in this command. A command with no `## Step` headings writes no marker.
Every step you enter gets its marker, a fractional one such as `2.5` included. Write it once per entry, including a re-entry after a correction, and still name the step in prose.
<!-- /include-block -->

## Flags

Parse leading flags off `$ARGUMENTS`:

- `--label <name>` — the label a PR must carry to be in scope. Default: `dependencies`
  (Dependabot's default). Pass to widen/narrow (e.g. `--label "dependencies,security"`
  matches PRs with **any** of those labels).
- `--squash` / `--merge` / `--rebase` — the merge method handed to `gh pr merge`.
  Mutually exclusive; if more than one is given, stop and ask which. Default: `--squash`
  (clean single commit per dependency bump).
- `--auto` — don't wait on CI. Enable GitHub auto-merge for each PR (merges when its
  required checks pass) and move on. Without it, each PR is merged immediately and, only
  if GitHub blocks on still-pending required checks, auto-merge is enabled as a fallback.
- `--dry-run` / `-n` — list the PRs that would be processed, in order, then stop. No
  branches touched, no merges, no worktrees.

## Preconditions (once, up front)

1. `my-command-tools doctor` — confirms `git` and `gh` are available. Then `gh auth status`
   for authentication, which `doctor` doesn't check.
2. `my-command-tools state` — it errors if you are not inside a git repo, and reports
   `branch` (record as `START_BRANCH`), `defaultBranch` (call it `MAIN`; `main` below is
   shorthand), and `changes`.
3. **Working tree must be clean** — both `changes.tracked` and `changes.untracked` empty.
   If dirty, first check for an
   in-progress merge (`.git/MERGE_HEAD`) before stopping — do **not** stash, reset, or
   abort the user's work. Tell them to commit or stash and stop.
4. Update and fast-forward local main: `git fetch --all --prune`, then
   `git checkout main`, then `git pull --ff-only origin main` as its own call. If the fast-forward fails, stop
   and report — local `main` diverged and needs a human.

## Select the PRs

List open, non-draft PRs carrying the label, based on main:

```
my-command-tools prs list --base main --label <label> --draft false --limit 200
```

One read-only call, JSON on stdout, with every field below already in it — no `--json` list to
name and no `| jq` to pipe it through.

- Keep only PRs where `isDraft == false` (belt-and-suspenders alongside `--draft false`).
- **Skip cross-repo / fork PRs** (`isCrossRepository == true`) — you cannot push the `/my-command:mc`
  conflict resolution to a fork. Collect them and report as skipped.
- Process in **ascending PR number** (oldest first) for a deterministic order.
- If there are none, say so and stop.
- **`--dry-run`:** print the ordered list (number, branch, title) and stop here.

## Per-PR loop (sequential — one PR fully done before the next)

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

Merging one PR changes `main`, so the next PR must be resolved and verified against the
**new** `main`. Process strictly one at a time. If a PR can't be safely merged, record it
and move on — never leave a branch mid-merge or a worktree behind.

For each PR (number `N`, branch `B`):

1. **Refresh the branch, then resolve conflicts with `/my-command:mc`.** Dependabot force-pushes its
   branches, so the ref you fetched in preconditions may already be stale by the time the
   loop reaches this PR — first `git fetch origin B` so `/my-command:mc` branches off the current tip
   rather than a stale one (branching off a stale base makes its push get rejected as a
   non-fast-forward). If a stale local `B` already exists from an earlier iteration, delete
   it (`git branch -D B`) so `/my-command:mc` recreates it from the fresh `origin/B`. Then invoke
   **`/my-command:mc -t B`** — it merges the latest `main` into `B` one conflict at a time and pushes
   `B`. If `/my-command:mc` reports `B` in its 🔴 "needs human" list (a conflict it could not
   resolve), **do not merge**: record `B` as blocked (unresolved conflict), skip to the
   next PR.

2. **Verify in an isolated worktree.** After `/my-command:mc`, `B` is up to date with `main` and
   checked out nowhere — `/my-command:mc -t` does its merge in its own worktree and tears that worktree
   down before returning. Check `B` out in a throwaway worktree and
   confirm the dependency bump is green before it touches `main`:
   - `my-command-tools worktree begin --branch B --existing --bootstrap`. `--existing`
     checks `B` out rather than creating it — creating it would throw away the bump `/my-command:mc`
     just pushed. It reports the `path`, and runs the repo's own
     `scripts/bootstrap-worktree.sh` if it has one. If git says `B` is already checked out,
     `git worktree prune` and retry.
   - If `bootstrapScript` came back `null`, the repo has no bootstrap of its own: follow a
     "Worktree Setup" section in `AGENTS.md`/`CLAUDE.md` if there is one, otherwise run the
     repo's install (`pnpm install` / `npm ci` / …) only if verification needs it. Symlink
     gitignored `.env` files from the main checkout — never copy or edit them.
   - `my-command-tools verify --cwd <path>` — it discovers and runs the repo's own gates in
     that worktree, and returns a bounded log for each failure. If it **fails because of
     this update**, record `B` as blocked (failed verification), remove the worktree, skip
     to the next PR.

3. **Merge into main.** Merge through GitHub so branch protection is honored (never push
   to `main` directly):
   - `--auto` given → `gh pr merge N --<method> --auto` and record `B` as queued.
   - Otherwise → `gh pr merge N --<method>`. If GitHub rejects it because required checks
     are still pending, fall back to the same command **with `--auto`** and record `B` as
     queued; on a clean merge record `B` as merged.
   - On a merged (not queued) PR, delete the branch in its own call:
     `my-command-tools cleanup --branch B --keep-local` — the worktree still holds `B`
     here, and step 4 removes it.

4. **Clean the worktree.** `my-command-tools worktree end --branch B --force`. The verb
   normally refuses to remove a worktree whose HEAD isn't on origin; `--force` is right
   here and only here, because these worktrees hold no authored work — just install
   artifacts that left the tree dirty. Never force-remove a worktree that holds real work;
   these never do.

5. **Refresh local main** before the next PR so its `/my-command:mc` resolves against the just-merged
   result: `git checkout main`, then `git pull --ff-only origin main` as its own call. (Skip the pull effect for
   queued/auto PRs whose merge hasn't landed yet — `/my-command:mc` fetches main itself regardless.)

## Finish

1. Return to the starting branch: `git checkout $START_BRANCH`.
2. Confirm no leftover worktrees: `my-command-tools worktree list`; prune any you created.
3. Report a concise summary:
   - ✅ merged into `main`
   - 🟡 had conflicts `/my-command:mc` resolved, then merged (name the files `/my-command:mc` touched)
   - ⏳ queued — auto-merge enabled, will merge when checks pass
   - 🔴 left for a human — with the reason (fork/cross-repo, unresolved conflict, or failed
     verification)
4. Never mark the run complete if anything is 🔴 without saying so explicitly.
5. <!-- include: shared/text-only-turn.md -->Deliver that report in this run's **closing turn** — the terminal step below — rather than alongside the tool call that precedes it.<!-- /include -->

## Notes

- **Dependency PRs only.** Scope is the label filter — never touch unlabeled or feature
  PRs. Non-draft only.
- Delegate all conflict resolution to `/my-command:mc` — never hand-merge here. Never force-push;
  merges only.
- Never merge a PR whose `/my-command:mc` conflicts are unresolved or whose verification failed.
- Respect branch protection: merge via `gh pr merge`, never a direct push to `main`.
- Worktrees live under `.claude/worktrees/`; remove each when its PR is done.
- `$ARGUMENTS` holds only the flags — this command takes no free-text criteria.
- <!-- include: shared/approval-own-call.md -->**A command that may need approval goes in its own Bash call** — `git fetch`, `git config`, and, as a narrow exception to the general rule to chain dependent mutations, branch-lifecycle operations such as checkout/switch, pull, remote-branch inspection, and local branch deletion. Folding one into an `&&` chain escalates approval to the whole compound command and costs a turn plus a retry. Put status output, pipes, and follow-up verification in separate read-only calls.<!-- /include -->
- <!-- include: shared/classifier-refusal.md -->A classifier refusal is not evidence that repository protections should be weakened. Inspect the refused command first; when the intended operation is safe and the refusal looks incidental to the command's shape — an over-broad chain, pipe, or extra flag — retry only the smallest exact command, never an allowlisted Bash pattern or a permission-settings change. **The remedy is always the command's form, and the two common refused shapes each have one:** a chained read-only probe (`head <file>; ls -l <dir>`) is refused as one command and succeeds when reissued as the single bare command you actually needed, so drop the chain rather than the intent — and where the probe was reading a file, `Read` answers it with no shell to judge; a heredoc composing a file is refused wholesale inside an isolated worktree, which is exactly where these runs work, so compose it with `Write` and change it with `Edit` instead of reaching for a quoting trick. **One refusal in this family is correct and stays correct:** a probe that names a `.env` file is refused because of the file, not the shape, and no smaller form of it is the fix — never rewrite it, never allowlist it, and never work around it. If you need a value from `.env`, ask me to run the command myself with `! <command>`.<!-- /include -->
- <!-- include: shared/refusal-final.md -->A refusal of a **PR merge or a remote-ref deletion is final.** Surface it to the human and carry on with the rest of the work. Re-expressing the same operation is refused for the same reason and costs a second turn: `gh api -X PUT .../pulls/N/merge` is `gh pr merge`, and `gh api --method DELETE .../git/refs/heads/...` is `git push origin --delete`, so neither is a narrow retry — nor is re-running one under `GH_TOKEN=...`.<!-- /include --> Step 3's `gh pr merge N --<method>` and the remote half of its `cleanup` call are where this fires.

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
