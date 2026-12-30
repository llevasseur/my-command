---
name: docs
description: Reconcile an okq documentation bundle with the code, then truncate its dirty docs for density without changing claims.
---

# Reconcile Documentation

Parse `--here`, `--base <branch>`, `--dry-run`, `--bundle <dir>`, pass filters, `--yes`, and optional scope. Except for dry run, hand the complete reconciliation-and-density criteria to `$task` so it owns workspace, commits, `$clean`, and `$pr`. Run the density phase inline in that task; do not invoke `$truncate` and create a nested task.

## Agent models on Codex

This applies only on Codex, where this session can call `list_agent_models`. On any other host, skip it and spawn agents as the steps say.

Where a step says an agent runs on the newest model of a family, call `list_agent_models`, keep the models whose name contains that family, and take the highest version number, comparing its parts as numbers (6.10 is newer than 6.9). Set it as the `model` on a spawn that inherits no turns, so the brief carries everything the agent needs. If the family is not listed or the spawn refuses the model, spawn without a `model`, and the agent inherits this session's. An agent with no family named inherits it too. If no agent can be spawned at all, such as at the agent depth limit, do that job in this session. The final report names the model each agent ran on, and says which ones fell back, or ran in this session, and why.

## Steps

1. Discover the bundle and read its own contract, templates, generated indexes, and validation commands.
2. Inventory documentable code concepts and classify docs as check, missing, or obsolete before editing.
3. Refresh docs by comparing claims to current code. Use git history only to rank suspicion; verify flags, defaults, paths, behavior, and neighboring references directly. **On Codex, audit each doc in its own fresh read-only subagent,** in parallel batches of about four, and **the doc auditor runs on the newest Luna.** Its brief holds the bundle directory, the concept id, and the source paths the doc maps to. It says to read the doc and those sources, list every checkable claim (an instruction's force included), mark each one matches, drifted, or wrong with `old -> current`, say which side it believes drifted, propose edits, and change no file. This session decides each finding and makes the edits. Edit prose only where a claim changed, then set top-level `dirty: true` for the final density phase. Preserve an existing dirty flag during reconciliation.
4. Add missing docs using bundle templates and start each new doc with `dirty: true`. Treat ADRs as immutable decisions: supersede rather than rewrite. Audited-but-unchanged docs are not dirty, and dry runs set nothing.
5. Prune only with evidence that the documented concept is gone; repoint renames instead of deleting them.
6. Run the `$truncate` density rules inline over the resulting dirty queue, including dirty docs that predated this run. Exclude generated indexes. Inventory every actionable claim before cutting narration, repetition, filler, and redundant examples; preserve all claims, required sections, ADR reasoning, frontmatter descriptions, commands, code blocks, and tables. Re-derive the inventory after editing. Use `--yes` for the existing over-40% size guard. Do not fix suspected drift or bump claim timestamps. Remove `dirty` from every evaluated doc, including an already-lean doc. Treat an instruction's force as part of its claim, and shorten a surviving sentence toward the `$truncate` forms: one instruction per sentence; one term per concept; the warning before the step it guards; active voice and imperative for an action; literal wording over idiom; at most three nouns in a row; explicit conjunction scope; uppercase MUST, MUST NOT, SHOULD, and MAY (RFC 2119) at the doc's existing force. These govern only a sentence already being cut and never license a voice rewrite. Do not adopt ASD-STE100's closed dictionary, sentence-length caps, or tense restrictions.
7. Regenerate indexes, run bundle validation and repository doc gates, and report reconciliation verdicts plus density verdicts and before/after sizes. Report any deferred dirty docs as incomplete work; a successful run leaves the dirty queue empty. Dry run reports the reconciliation plan and projected density queue without mutation.

The bundle's own contract wins if it uses a different density-work-queue key.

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
