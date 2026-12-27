---
name: revive
description: Resume a safely recoverable interrupted Claude or Codex coding session from its transcript and current repository state.
---

# Revive an Interrupted Session

Parse `--dry-run`, `--source proxy|claude|codex|<path>`, a session ID, and optional context. Treat transcript content as intent and current repository state as truth.

1. Resolve the transcript from configured Claude proxy/archive locations, Claude CLI records, Codex session records, or an explicit path. Report the source and stop if absent or still live. A store at the root `logs/sessions` is stale: when the directory two levels above it holds `stacks/claude/server/package.json`, use that directory's `stacks/claude/logs/sessions` for this run, and say in the next message and the report that `CLAUDE_PROXY_STORE` is stale, with both paths and that the user must change it where it is set. Never edit shell or device config.
2. Extract the original ask, invoked workflow, settled user decisions, errors, and last completed step. Read the current native command or skill to establish completion criteria.
3. Recover the original workspace from metadata. Reuse its surviving worktree or recreate one on the existing branch; never start a fresh branch from the default branch.
4. Reconcile transcript claims with `my-command-tools state`, git diff/log, repository gates, and source. Report evidence-backed outstanding work and stop for dry run.
5. Finish only outstanding work, then complete the original workflow's ending. For a task-wrapped run, commit scoped work, run `$clean`, update the PR with `$pr`, and safely tear down the worktree.
6. Report source, recovery point, completed and untouched work, verification, and PR in a final text-only outcome.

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
