---
name: changelog
description: Add a concise, factual CHANGELOG.md entry for the work in the current branch or session.
---

# Changelog

Derive the entry from `my-command-tools state` when available, plus the current
diff and commits since the task base; never guess.

## Entry shape

The repository's own convention decides the shape. Look for it in this order
and follow the first source that states one: written guidance in `CLAUDE.md`,
`AGENTS.md`, or `CONTRIBUTING.md`; a changelog skill or command the repository
ships; then the newest entries in `CHANGELOG.md`, matching their heading
format, grouping, area tags, PR references, length, and voice. Only when the
repository states none, use this fallback: one bullet per change a user can
see, a short bold lead naming the change, then a sentence or two on what a
reader sees or gets. Give at most one "because" clause and no nested lists, and
leave out internal wiring unless it changes visible behavior.

1. Find the root `CHANGELOG.md` and settle the convention in the order above. Fall back to Keep a Changelog (`## [Unreleased]` or `## YYYY-MM-DD`, grouped under Added / Changed / Fixed / Removed) only when the repository sets no precedent.
2. Add one factual entry to that shape in the appropriate newest-first location. Group related work into one bullet and do not invent PR or issue numbers.
3. Edit directly. Do not commit unless the surrounding workflow authorizes it.
4. Report the exact entry and location.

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
