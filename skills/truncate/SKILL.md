---
name: truncate
description: Rewrite an okq documentation bundle for density without changing any claim, using dirty frontmatter as the default work queue.
---

# Truncate Documentation

Parse `--here` / `-h`, `--base <branch>`, `--bundle` / `-b <dir>`, `--all` /
`-A`, `--dry-run` / `-n`, `--yes` / `-y`, and optional scope. `-a` is not an
alias for `--all`. Except for dry run, hand the resolved density-pass criteria
to `$task`; it owns workspace setup, commits, `$clean`, `$pr`, and teardown.
Do not forward selection flags as `$task` flags.

1. Discover the bundle with `okq`, read its contract and templates, and resolve
   installed okq reference/maintenance skills when available.
2. Build the queue from `dirty: true` by default, every concept with `--all`, or
   exactly the explicit id/path/topic scope. Explicit scope overrides the dirty
   filter. Exclude generated indexes. An empty queue is a successful no-op.
3. Evaluate each doc independently, using Codex subagents in parallel only when
   delegation is allowed. Inventory every actionable claim first: commands,
   flags, defaults, paths, environment variables, behavior, ordering,
   guardrails, links, and non-obvious constraints.
4. Cut narration, ceremony, unactionable justification, repetition, filler, and
   redundant examples. Preserve every inventoried claim, required section, ADR
   rationale, frontmatter description, command line, code block, and table.
   Never fix suspected drift, add claims, rewrite voice, or bump timestamps.
5. Re-derive the claim inventory after each edit and restore anything missing.
   Confirm cuts over 40% unless `--yes`. Remove `dirty` from every evaluated doc,
   including an already-lean `reviewed` doc; dry run changes nothing.
6. Regenerate indexes and run bundle validation, deadlink, orphan, and repository
   doc gates. Report verdict and before/after size per doc, plus suspected drift
   left for `$docs`.

When a surviving sentence gets shorter, shorten it toward these forms. They
govern how a sentence already being cut comes out; they never license a voice
rewrite. One instruction per sentence. One term per concept, reused rather than
varied. The warning before the step it guards. Active voice and imperative for
an action. Literal wording over idiom. At most three nouns in a row. Explicit
conjunction scope. Uppercase MUST, MUST NOT, SHOULD, and MAY (RFC 2119) where
the obligation is the point, preserving the doc's existing force. An
instruction's force is part of its claim. Do not adopt ASD-STE100's closed
dictionary, sentence-length caps, or tense restrictions: they serve a
limited-vocabulary human reader and cost precision here.

Use `okq` for bundle queries rather than text grep. Quote glob-bearing arguments
for zsh. The bundle's own contract wins. The goal is higher signal per token,
not shorter text at any cost.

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
