### Codex inside T3 Code

Use these overrides only with T3 tools. Discover the available names and schemas.
The thread's run includes inline skills. A spawned or delegated agent and everything
it invokes keep the ordinary checkout and foreground wait rules. They never hand
off, watch, unwatch or launch threads. **Linking applies everywhere.** Immediately
after opening, taking over or pushing to a PR, call `link_pull_request` with its
full URL (`link_pull_requests` for a stack), unless the host already linked it.
Report a failed link. Use the host's PR and CI tools when available.

**Choose the workspace before making a branch.** In the thread, call
`t3_worktree_status` once early and compare its path, repository and branch with
live git state. Resolve the main checkout separately from the worktree list.
Never operate on another project inherited from the thread. Keep this decision
through inline calls. Explicit `--here` wins over `--worktree <path>`, which
wins over automatic selection. Leave a supplied path to its caller.
`--mc-worktree` selects the ordinary MyCommand lifecycle instead of T3 allocation.
Forward it through nested skills. If the checkout is outside the attached
workspace, tell the user T3's diff panel cannot show it. Do not launch a thread
unless asked.

- With `attached: true` for a fresh task or the requested branch, reuse the
  thread's feature checkout. Run `my-command-tools worktree begin --branch <branch> --existing --adopt --bootstrap`
  once, use its absolute path, shotsDir and bootstrap result, and never cut another
  branch there. Pass that path to review and feedback as borrowed. Keep the
  original ownership in the outer run.
- With `attached: false` for a new worktree branch, make
  `t3_worktree_handoff` the last call before doing any work. Supply the planned
  branch, `startFromOrigin: true` (for a stacked base use `baseRef` and
  `startFromOrigin: false`), and a `continuationPrompt` preserving the outermost
  invocation, flags, criteria, repository, main path and merge target. Resume
  with fresh status and adopt the resulting checkout. A failed handoff is a
  blocker to report, never a reason to create a second checkout.
- An existing branch never takes a handoff. Check the worktree list first.
  Reuse a matching available checkout by absolute path, without resetting,
  re-bootstrapping or removing it. Stop on conflicting work or another owner.
  Otherwise use MyCommand's existing-branch flow. Only its creator tears it down.
- Leave a T3 checkout standing through PR, review and repair. Report its path
  and manual removal even after thread deletion. Only the outer `$god` may
  retire its own adopted T3 worktree after confirmed merge, as its last action
  under the normal safety checks. Preserve borrowed and unrelated worktrees.

**Wait in the thread.** After the last push, when checks or reviews are pending,
call `watch_pull_request` once (`until: "merged"` for a merging run, otherwise
`until: "checks"`). Keep the PR URL, base, branch, head SHA, active step,
remaining repairs, verification and model notes. End the turn without polling.
On wake continue the same step without registering the active watch again.
Re-read the PR, head SHA, base, merge state, reviews, conflicts and CI for that
exact head. A wake alone proves nothing. Invalidate stale checks after any push,
resolve failures within the remaining budget and recheck before merging. Use a
head guard on merge. If already merged, verify the merged head and continue
post-merge work once. If still pending, let the active watch wake the thread.
Call `unwatch_pull_request` for every watch before terminal handback or closure,
including on failure, before removing the checkout.

**A watch or handoff is a pause.** Say what is pending and what resumes it,
then end the turn with no `RETURN` marker. Keep the closing todo open. This
overrides every closing rule including inline handback. Only the actual terminal
outcome emits the invocation's marker, exactly once.
