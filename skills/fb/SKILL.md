---
name: fb
description: Implement feedback through the task workflow on the current branch or an existing target branch.
---

# Apply Feedback

Inside T3 Code, run `my-command-tools section codex-t3-host` before setup. Its workspace, linking and pause rules override the steps and closing turn below. A watch or handoff pauses without `RETURN`. Resume the same run and close only once.

Open each step with `STEP <n>/<N>` and its name, once per entry. Count the top-level numbered steps, including skipped ones in the denominator.

Announce steps 1/3 (resolve checkout), 2/3 (run task) and 3/3 (report). Preserve all task models, fallback reasons and verification gaps.

Parse `--target <branch>` / `-t <branch>`, `--worktree <path>`, `--no-implement`, and `--defer-checks`, and treat the remaining prompt as task criteria.

- With `--worktree <path>`, the checkout already exists and belongs to whoever
  dispatched this run: make none of your own, work through absolute paths beneath
  it, pass the path to the task workflow as `--worktree <path>` in place of
  `--here`, and leave it standing at the end.
- Without a target, invoke `$task --here <feedback>` in the current checkout.
- With a target, fetch and verify the existing local or remote branch, then use
  `my-command-tools worktree begin --existing` when available to create a fresh
  worktree at `.codex/worktrees/<safe-branch>` without creating a new branch.
  Work there and invoke `$task --here <feedback>`. Address that checkout by the
  absolute path the helper reported, copied byte for byte — an existing checkout
  entered, never a new one requested by name. **Read `references/edge-cases.md`
  in this skill's directory only when the helper refuses the branch or the
  teardown, or the target repository is not the one this session started in.**

- With `--no-implement`, forward it: `$task --here --no-implement <feedback>` in
  either mode. The task workflow then implements nothing and runs its remaining
  steps — anti-slop lint, the verification loop, cleanup, pull request — over the
  work the branch already carries. The feedback, if any, is no longer what to
  build but what the verifier should prove; with none given, the verifier infers
  intent from the diff and the pull request body. The task workflow's own
  has-work check is the only guard: a branch with commits is cleaned and its
  pull request updated, which is what publishes the recorded screenshots, and a
  branch with none stops without opening an empty pull request. Teardown
  ownership is unchanged — yours with a target, nobody's without.
  This flag lives here rather than on the task workflow because only
  this workflow checks an existing branch out into a worktree.

- With `--defer-checks`, add it to the `$task` call, which then leaves the claim
  check to the workflow that dispatched this run.

Remove only a checkout this feedback run created, through `worktree end` after confirming clean and pushed. Never create a missing target branch. The `$task` workflow owns implementation, verification, commits, `$clean`, `$pr`, and safe worktree teardown. Report the branch before work and the PR number and URL at completion. `$task` has checked its report's claims, except with `--defer-checks`, when the report says they are not checked yet. Pass its statements on without making them stronger, and take anything added here from a command's output.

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
