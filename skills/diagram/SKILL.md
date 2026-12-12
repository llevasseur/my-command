---
name: diagram
description: Draw the architecture a change produces as one Mermaid diagram and attach it to that change's pull request.
---

# Diagram

Draw the architecture a change produces, as one Mermaid diagram, and put it where the change is
being reviewed. The subject is a **change**, not a repository: render the system **after** the
change and mark what the change added or moved, so a reviewer sees the shape before reading the
diff.

Arguments are leading flags followed by free text; the free text is a focus hint naming the
layer, boundary, or flow the diagram should be about.

## Flags

- `--target` / `-t <PR-number-or-branch>` — diagram that pull request, or that branch's, instead
  of the current branch's. A bare number is a PR number.
- `--kind` / `-k <flowchart|sequence|class|er|state>` — force the diagram type; otherwise it is
  chosen from the change.
- `--comment` / `-c` — post a pull-request comment instead of updating the block in the body.
- `--out` / `-o <path>` — write the diagram into that Markdown file instead of posting it.
- `--dry-run` / `-n` — render it in the reply and change nothing.

## Where the diagram goes

Always the same fenced Mermaid block wrapped in `<!-- diagram:start -->` and
`<!-- diagram:end -->` under an `## Architecture` heading, so a re-run replaces what the last run
wrote rather than stacking a copy. Resolve the destination in order and name the one you used:
the `--out` file; the reply alone under `--dry-run`; the open pull request's body (or a comment
under `--comment`); otherwise **hand the block back unattached** — this skill never opens a pull
request.

A pull-request body may hold text a human wrote. Only the marker block is yours: preserve every
other byte, and append the block when no markers exist yet.

## Steps

0. **Look for a diagramming skill before anything else**, on every run. Another installed skill
   may already own Mermaid's syntax and its diagram-type choices, and it is maintained against
   the grammar itself while step 4 below only carries the failures seen so far. Check what the
   session actually offers rather than assuming a name; a Mermaid or software-diagramming skill
   is the match, and load it before writing any Mermaid. Finding none is an expected answer, not
   a failure: say so once and follow steps 3 and 4 as written, and never install one to satisfy
   this step. Where a loaded skill and this file disagree about syntax or diagram type, the skill
   wins; where they disagree about what the diagram is *for* — one claim about one change, marked
   nodes, 5 to 20 real names, the marker block — this file wins.
1. **Resolve the subject and its diff in one batch.** `my-command-tools state` gives the branch,
   base, commits, and per-file diffstat; pass `--cwd <absolute path>` for another checkout rather
   than changing directory. Read the pull request through the GitHub CLI for its number, URL, and
   body — **a missing pull request is an expected answer**, not a failure, and falls through to
   the unattached destination. An empty diff means there is no architecture to draw: say so and
   stop.
2. **Read the change as one batched pass.** Enumerate every path first, then issue those reads
   together instead of one per turn, and read each file once — a file already in context is not
   re-read because a different symbol is now interesting. Read for structure: which modules exist
   afterwards, what calls what, where a request enters, where state is written. Follow an import
   or route registration one hop past the diff when that hop is what the new code attaches to.
3. **Decide the one claim.** Mark the nodes the change added or moved and leave untouched context
   plain. Arrows follow data or control, one direction per edge, labelled when the ends do not
   say it. Roughly 5 to 20 nodes; collapse a layer or narrow to the focus hint rather than
   exceeding it. Every node names a real module, route, table, or file — never `Component A`. One
   diagram, and say what you left out. Pick `flowchart` for a module or data-flow change,
   `sequence` when order is the point, `er` for a schema change, `class` for a type hierarchy,
   `state` for a lifecycle.
4. **Write Mermaid that renders.** GitHub shows an invalid diagram as a red error block. Quote a
   label holding brackets, parentheses, a colon, a comma, or a quote. Never use `end` as a node
   id. Keep node ids bare identifiers and put paths in labels. Use one edge-label form. Give a
   `subgraph` a quoted title. Allow no HTML beyond `<br/>`. Declare direction once, and prefer
   `LR` for a pull request's width. Mark changed nodes with a `classDef`, not with colour words
   in the label. Validate with the Mermaid CLI when it is already on PATH; when it is not,
   **do not install it** — check the diagram against these rules by inspection and say in the
   reply that it was checked rather than rendered.
5. **Attach it** to the resolved destination: rewrite only the marker block in the pull-request
   body, edit your own previous diagram comment rather than adding a second one, or edit between
   the markers in the `--out` file. Compose the body text as a file rather than an inline
   heredoc. Touch no code, no tests, and no other file; do not commit and do not push.

## Composing into a task run

`$task` can weave this skill in. After the pull request is opened is the normal position — the
diagram lands in the body in one pass. Before it, there is nothing to attach to, so the run
produces the block and hands it back for the pull-request step to include, saying plainly that
it is unattached; if the pull request is opened without it, run this skill again afterwards. It
never blocks the task: an unresolvable subject or a failed attachment is reported and the run
continues.

## Rules

- Every node comes from something actually read. A plausible box for a service the repository
  does not have is worse than no diagram, because a reviewer will believe it.
- Re-running is safe: the markers make it a replacement.
- A change with no architectural content — copy, a version bump, a comment cleanup — is a
  legitimate "nothing to draw". Say that instead of drawing two boxes.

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
- Lead with what the diagram claims and where it landed, or with why there was
  nothing to draw, and name the diagramming skill step 0 loaded or say that
  none was installed.
- The last line, alone and written exactly once, is `RETURN` and the name this
  run was invoked under.
- User messages, and recap prompts or notices after a compaction, get a
  text-only reply before any more tool calls. A compaction boundary is a
  checkpoint, not an ending: say where the run stands, and restore the anchor
  if it was lost.
- After a message to another agent or a subagent's result returns, close in a
  message of your own. Their output is not this turn.
