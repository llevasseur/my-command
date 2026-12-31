---
name: merge-deps
description: Safely batch-merge open dependency pull requests with conflict resolution and isolated verification.
---

# Merge Dependency Pull Requests

Parse `--label <name>` (default `dependencies`), one merge method (default squash), `--auto`, and `--dry-run`.

1. Use `my-command-tools doctor` and `state` when available to confirm
   authenticated git and GitHub state, no unrelated in-progress merge, and a
   clean worktree. Fetch and fast-forward the default branch.
2. List open non-draft PRs against the default branch with the label. Skip forks, sort oldest first, and make dry run report-only.
3. Process one PR fully before the next: fetch its head freshly, invoke `$mc --target <branch>`, and skip unresolved conflicts.
4. Verify in `.codex/worktrees/deps-<safe-branch>` using
   `my-command-tools worktree begin --existing`, repository bootstrap, and
   `my-command-tools verify` when available, the full run on the exact commit to be
   merged. End it with the toolkit only
   after confirming it has no authored or unpushed work. Retire the merged PR's
   remote branch with the helper's `cleanup` verb, keeping the local ref, rather
   than deleting the ref by hand — the platform's auto-delete setting has usually
   already taken it, and the verb reports that as an outcome instead of a failure.
5. After the last push and before the merge, run `my-command-tools evidence <number>` once: it attaches the PR's `verification` artifact to the head commit, uploads nothing, and exits 0. A `warning` from it goes in the report and never holds up the merge. Merge through `gh pr merge`, respecting branch protection. Refresh the default branch between PRs and report merged, queued, conflict-resolved, and blocked items.

## Git call shape

- Issue a command that may need approval as its own shell call — fetch, config,
  and branch-lifecycle operations such as checkout/switch, pull, remote-branch
  inspection, and local branch deletion. Folding one into a chain escalates
  approval to the whole compound command and costs a turn plus a retry.
- A refusal of a PR merge or a remote-ref deletion is final. Surface it to the
  human and carry on with the remaining PRs; re-expressing the same operation
  through a raw API call or a different credential is refused for the same reason
  and costs a second turn. The merge, and the remote half of the `cleanup` call
  beside it, are where this fires.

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
