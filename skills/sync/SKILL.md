---
name: sync
description: Update or check installed MyCommand Claude commands and Codex skills from their source without overwriting local work.
---

# Sync MyCommand

Parse `--check` as read-only. Detect whether the active workflow is a symlinked git clone, copied wizard install, or plugin installation.

- For a clone, resolve its root from the installed command or skill, fetch, compare with the remote default branch, and report commits behind for `--check`. Require a clean clone before `git pull --ff-only`, then rerun its supported installer so new commands, Codex skills, and device tools are discovered.
- For a copied install or plugin, use its supported update flow. If read-only checking is unavailable, report that rather than mutating state.

Never reset, stash, force, or overwrite local work. Explain whether a new Codex session is needed to pick up already-loaded skill changes. If the installer refuses to replace an existing hooks directory because it holds files the repo does not ship, relay that refusal and stop — do not delete them.

Finish with `my-command-tools doctor` when available so command, skill, toolkit,
and PATH state are reported together. Read `hooks.armed` from that same result and
report it either way rather than assuming the registration landed: a workflow gate
is inert until the settings file registers it, and command files reach a device by
paths that never run the installer. `hooks.armed: false` is a failure of this sync
— quote `hooks.reason` and run `hooks.hint`.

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
