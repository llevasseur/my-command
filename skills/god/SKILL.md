---
name: god
description: Take a task unattended through implementation, review, CI repair, merge into the chosen merge target, and local update of that branch.
---

# Unattended Task to Merge

Use only when the user explicitly invokes `$god`, `/god`, or requests an unattended task-to-merge workflow. Parse task workspace flags, `--into <branch>`, `--auto`, merge method, `--fix <n>`, `--no-review`, and `--defer-checks`; reject draft mode. `--defer-checks` skips step 6 and returns once the PR is merged and the merge target pulled, giving the merge commit and saying the claims and the deploy are not checked yet. Step 7 still runs. It is set by a workflow that dispatches this run as a unit and runs both checks itself.

**The cut point and the merge target are two separate decisions.** The workspace
flag that names a base branch is forwarded to `$task` and decides only where the
work branch is cut. `--into <branch>` decides where the finished PR lands, is
never inherited from the cut point, and is the only thing that moves the merge
target: without it the merge target is the repository default branch, so an
invocation that predates the flag behaves unchanged. A run that wants both a
non-default cut point and a non-default landing branch states each one.

**The handoff note.** The receiver gets this note and the branch, and none of the earlier
conversation. Under 60 lines, with `none` for an empty heading and `not known` for a missing
fact, never a guess:

- **Where:** branch, the worktree's absolute path, base, merge target, pull request number and URL, and who removes the worktree.
- **Asked:** the criteria word for word, or the path of the file that holds them, and the paths this work must not touch.
- **Built, and why:** what changed, by file, and each decision with its reason, including an approach tried and dropped.
- **Proved:** each check that ran, its result, and the commit it ran on, from the command's output. Then what was not run.
- **Open:** what is left, known gaps, and each finding already rejected, with its reason.

One owner at a time: the sender makes no edit, commit or push on that branch until the receiver
has returned. A check covers only the commit it ran on, so the receiver reports what it ran on
the final commit apart from what the note says. Where the note and the code disagree, the code
is right, and the report says so.

1. Record the main checkout and task branch, and resolve the merge target once —
   `--into <branch>` when given, the default branch otherwise. Invoke `$task`
   with `--sub` and `--defer-checks`, since step 6 checks this run's report, so its cleanup and PR stage runs as one delegated subagent,
   which does nothing else, and require the resulting PR to belong to this run's
   branch. Added workflows are forwarded untouched
   with one exception: a `ticket` entry is rewritten to invoke `$ticket --yes`,
   so an unattended run never hangs on a prompt. It does **not** reach the
   forbidden-transition list, which refuses whatever flags it is handed.
   **When this run was itself dispatched as a subagent,** and does not work in place,
   give `$task` to a fresh builder agent instead of running it in this session, so
   the review, the CI wait and the merge stay out of the context that built the
   change. Make the worktree first unless one was passed in, hand its path over as
   `--worktree <path>`, pass the criteria and any *Start here* list on word for
   word, and ask for a report that ends with the handoff note. Work from that note
   and do not retrace the build. Step 7 removes a worktree made here. When no
   subagent can be dispatched, run `$task` in this session and say so.
2. Re-resolve the PR from GitHub. Unless review is disabled, run `$review` on it
   from this session, never inside the cleanup subagent: `$review --target
   <number> --defer-checks`, plus `--worktree <path>` when a checkout of the branch still stands.
   `$review` hands the review to a separate reviewer agent, this session checks
   the findings, and a fresh agent applies the valid ones from the handoff note. Never pass its here mode, which makes this session its own
   reviewer. When it cannot run, for example because no subagent can be
   dispatched, carry on and report the merge as unreviewed. When the PR's base is not the merge target, retarget
   it — `gh pr edit <number> --base <merge target>` — before anything else, since
   the PR wrapper opens every PR against the default branch by design and stays
   untouched, and since `$mc` reads a branch's base from that same PR. Then detect
   conflicts against the merge target locally with
   `git merge-tree --write-tree <merge target> <branch>`; invoke
   `$mc --target <branch>` when needed and stop on unresolved conflicts.
3. Watch the checks without foreground sleeps. `--auto` skips the wait only when a required check runs the repository's tests, since GitHub merges at once without one. Nothing merges without a passing full run on the exact commit being merged: green checks that run the tests, or, where the repository has none, one full local `verify` on that commit, reusing the task workflow's when it ran on the same commit. For red CI, inspect the failing job log and spend at most the requested repair rounds, each a fresh agent that gets the updated handoff note and runs `$fb --target <branch> --defer-checks`, or `$fb --worktree <path> --defer-checks` where a checkout of the branch still stands. When no subagent can be dispatched, run it in this session.
4. Merge with `gh pr merge` using the requested method and branch protection; the PR's base is already the merge target, so the merge takes no extra flag. Never use `--admin`, force-push, or push directly to the merge target. If checks are pending, enable auto-merge; if the base moved, refresh conflicts once.
5. Check out and fast-forward the local merge target in the recorded main checkout. Stop on divergence. Then retire the task branch with the repository helper's `cleanup` verb rather than by hand: a squash merge leaves no shared history, so git calls the branch unmerged and refuses to delete it, and the platform's auto-delete setting has usually already taken the remote ref, so deleting it again fails too. The verb settles both halves against the merged pull request instead of against git's error, and reports which of them was already done. It reports the local branch as `checked-out` while a worktree holds it: leave both for step 7, because later steps still need the checkout.
6. Unless `--defer-checks` was given, check the report and the deploy, whatever the outcome was.
   - **Claims.** Write the draft report to a file, without the deploy or step 7's worktree and calling nothing live. Then run `my-command-tools claims record --report <that file>`, and hand the `brief` it prints, word for word, to one fresh read-only subagent (the grader agent where installed) that did not write, prepare, or review the change. For each unsupported claim, run the check that settles it, take the claim out, or reword it to what the record shows. One round only. Then delete the folder with `my-command-tools claims end --dir <folder>`. The report says how many claims were checked and corrected. **When the check cannot run,** it says the claims were not checked, and why: no subagent, or a verb that refuses, as it does for a Codex session, because it reads Claude Code transcripts only. When merged code is wrong, say so plainly near the top and add a prompt to copy, `$god Reproduce this first: <claim>. Evidence: <quote>. If you can't reproduce it, change nothing and report that. Otherwise fix the cause, and add a test that fails without the fix.` Never start it. This check never blocks or undoes a merge.
   - **Deploy.** For a merged PR, run `my-command-tools deploy-check --pr <number>` as one foreground call with a 400-second timeout. It stops five minutes after the merge. Report its `status` from its own output: `passed`, `failed` with the `failedStep`, `replaced` by a newer deploy that contains this commit, still `running`, `none` with its `reason`, or not checked. Call the change live only when it says `live: true`. Never change a secret or a repository setting, or re-run the deploy, to fix one. A queued PR skips this in one line.
7. Remove this run's worktree, as the last action before the report, since the session may be running inside it. Take the first case that fits, and name it in the report:
   - **It was passed with `--worktree <path>`:** it stays, because the workflow that made it removes it.
   - **Nothing merged** (queued, stopped before the merge, or no change): the worktree stays, with one exception. When this run made it for a builder that changed nothing, so `my-command-tools state --cwd <path> --base <cut point>` reports `hasWork: false` and the tree is clean, remove it from the main checkout, each in its own call: `my-command-tools worktree end --branch <branch> --force`, then `my-command-tools cleanup --branch <branch> --base <cut point> --keep-remote`. Left behind, the unpushed branch blocks the next run of the same ticket.
   - **No worktree holds the branch:** `$task` removed its own, or the run worked in the main checkout. There is nothing to remove.
   - **Otherwise remove it,** including one a host app such as T3 Code made, and also when another workflow started this run. Send one shell call, since the session's own folder is gone once the first command returns: `cd <main checkout> && my-command-tools worktree end --branch <branch> && my-command-tools cleanup --branch <branch> --keep-remote`. The first verb stops leftover processes such as dev servers and leaves this session running. It accepts a branch the platform already deleted when `HEAD` is the merged PR's final commit. The second deletes the local branch, since step 5 settled the remote one.

   A refusal is final: uncommitted changes, a later commit, or a PR it could not read. The worktree stays, and the report gives its path and the reason. Never force it outside the exception above. A workflow that started this run carries on from the main checkout, and sends its next shell call again if that is refused because the folder no longer exists.
8. Report task, merge target and any retarget, review (what was applied, and each rejected finding with its reason), repairs, checks, the task workflow's verify verdict with its tier and round count (naming a red verdict that merged as merged red, since the verdict is advisory and checks alone decide the merge), merge, local update, how many claims were checked and corrected, the deploy, and the worktree in a final text-only outcome. The worktree is either removed, or still standing with its path and the case that kept it. For a removed T3 Code worktree, add that another message in the same thread can bring the folder and the branch back.

Use `my-command-tools doctor`, `state`, and `verify` for deterministic repository checks when available.

## Git call shape

- Issue a command that may need approval as its own shell call — fetch, config,
  and branch-lifecycle operations such as checkout/switch, pull, remote-branch
  inspection, and local branch deletion. Folding one into a chain escalates
  approval to the whole compound command and costs a turn plus a retry. Put
  status output, pipes, and follow-up verification in separate read-only calls.
- A classifier refusal is not evidence that repository protections should be
  weakened. Inspect the refused command first; when the intended operation is
  safe and the refusal looks incidental to the command's shape — an over-broad
  chain, pipe, or extra flag — retry only the smallest exact command, never a
  permission-settings change.
- A refusal of a PR merge or a remote-ref deletion is final. Surface it to the
  human and carry on with the rest of the work; re-expressing the same operation
  through a raw API call or a different credential is refused for the same reason
  and costs a second turn. Steps 4 and 5 are where this fires: the merge, and the
  remote half of the `cleanup` call that follows it.
- Step 7's removal is the one chain to keep whole: a later call may have no
  folder to start in.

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
  checkpoint, not an ending: say where the run stands, and restore the anchor
  if it was lost.
- After a message to another agent or a subagent's result returns, close in a
  message of your own. Their output is not this turn.
