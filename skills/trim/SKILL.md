---
name: trim
description: Assess whether the current Codex conversation is safe to compact and emit a focused continuation summary only when safe.
---

# Compaction Safety

This workflow is read-only. Assess concrete conversation and repository evidence:

- `C1 CLOSED`: no active edit, command, merge, or pending result.
- `C2 RECOVERABLE`: a summary can preserve goal, decisions, branch/worktree state, changes, checks, findings, blockers, and exact next action.
- `C3 PROGRESS`: material work occurred since the last compaction.
- `N1 STUCK`: repeated failures would lose important negative knowledge.
- `N2 LIVE`: a process, conflict, mutation, or user decision remains pending.
- `N3 VERIFIED`: completed work has relevant verification.

Run `my-command-tools trim` first where it is available, and read its fields rather than
arguing the same questions from memory. It answers four of the six deterministically — C1's
returned-calls half, C3, N1's repeat arithmetic, and N2 — from the session transcript and the
repository, with no key, no network call and no fail-open path. `gates.<id>.answer` is `Y`,
`N`, or `unknown`, and `gates.<id>.evidence` is the sentence to carry into the matching
evidence line.

`unknown` is an answer and not a failure. C2 and N3 are always `unknown`, because whether a
summary would preserve the goal and whether completed work has the verification it needed are
judgements. So are the clauses reported as `residual` on C1 and N1 — mid-tool-sequence, and
whether compressing would hide useful negative evidence. A gate marked `partial` is
half-answered and the rest is yours. The verb prints no verdict: `verdict` is `null`, because
six gates decide the outcome and two are not the toolkit's to answer.

Expect `unknown` for every transcript gate on a Codex-only device. The reading comes from the
workflow gate library, which the Codex install does not place beside the toolkit, and from
Claude Code's own session transcripts. The repository halves — the working tree behind C3, the
unmerged paths behind N2 — still answer. Judge the rest from the conversation and say that is
where the evidence came from.

Output exactly those six evidence lines. Recommend compaction only for `C1=Y`, `C2=Y`, `C3=Y`, `N1=N`, `N2=N`, `N3=Y`. Otherwise end with `CONTINUE -- <smallest action>`. When safe, end with `TRIM` and a copyable Codex continuation summary that preserves all active state and discards superseded narration and repetitive output.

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
