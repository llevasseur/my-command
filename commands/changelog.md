---
description: Add a concise changelog entry to CHANGELOG.md for the work done in this session
argument-hint: "[optional summary or area to record]"
allowed-tools: Bash(git:*), Bash(my-command-tools:*), Read, Edit, Write
---

Add a changelog entry describing the work from this session, held to the shape below.

The `<command-args>` block above, if non-empty, is a summary or area tag to record; otherwise derive the entry from the actual changes.

<!-- include-block: shared/step-marker.md -->
**Open the first message of each step with `STEP <n>/<N>`.** Copy `<n>` from the `## Step` heading as written (`1.5` stays `1.5`, and `0` stays `0`). `<N>` is the number of `## Step` headings in this command. A command with no `## Step` headings writes no marker.
Every step you enter gets its marker, a fractional one such as `2.5` included. Write it once per entry, including a re-entry after a correction, and still name the step in prose.
<!-- /include-block -->

<!-- include-block: shared/changelog-entry-shape.md -->
### The entry's shape

**The repo's own convention decides the shape.** Look for it in this order and follow the first source that states one:

1. **Written guidance:** `CLAUDE.md`, `AGENTS.md`, or `CONTRIBUTING.md` on how entries are written.
2. **A changelog skill or command the repo ships** (`.claude/commands/`, `.claude/skills/`, `.agents/skills/`). Its instructions are the repo's shape.
3. **The newest entries in `CHANGELOG.md`.** Match their heading format, grouping, length, and voice.

**Only when the repo states none, use this shape:**

- **One bullet per user-visible change.** Not one per file, and not one per decision made along the way.
- **A short bold lead naming the change**, then a sentence or two on what a reader sees, gets, or can stop doing once it ships.
- **At most one "because" clause, and no nested lists.** A bullet that needs sub-bullets is carrying two changes: split it, or cut the one nobody sees.
- **Internal wiring stays out** unless it changes behavior someone sees.
<!-- /include-block -->

## Steps

1. Figure out what changed: `my-command-tools state` reports the branch's `commits`, the per-file `diffStat`, and any uncommitted `changes` in one call. Read the diff itself where a bullet needs more than a filename. Base the entry on real changes, not guesses.
2. Find `CHANGELOG.md` at the repo root. If none exists, create one using the [Keep a Changelog](https://keepachangelog.com) layout.
3. **Settle the repo's convention before writing**, in the order the shape above gives. From the existing entries take the heading format (dated vs. versioned), the grouping (Added / Changed / Fixed / Removed), any area tags or PR references, and the length and voice. Only fall back to Keep a Changelog (`## [Unreleased]` or `## YYYY-MM-DD`, grouped under Added / Changed / Fixed / Removed) when the repo sets no precedent.
4. Write the entry to the shape above and insert it in the right place (most recent first). Group related changes into a single bullet rather than one per file.
5. Don't invent a PR/issue number — include one only if it's known from the arguments or the branch.

## Finish

- Apply the edit directly. Don't commit unless the repo's flow expects the changelog committed with the work.
- Report the entry you added and where. <!-- include: shared/text-only-turn.md -->Deliver that report in this run's **closing turn** — the terminal step below — rather than alongside the tool call that precedes it.<!-- /include -->

## Close the run in a text-only turn

<!-- include-block: shared/closing-turn.md -->
**How a run ends depends on how it was invoked.** A message with text and zero tool calls ends the assistant's turn, and only such a message records an outcome.

- **Outermost** (the user typed this command) **and subagent** (dispatched with the `Agent` tool): close in a text-only turn. Make the last tool call, let it return, then reply with text alone.
- **Nested inline** (another command invoked this one with the `Skill` tool): this run hands back without spending a text-only turn. Write the report and the marker as text in the same message as the parent's next tool call. A text-only turn here would strand the parent's remaining steps.

In every case:

- **Anchor the ending before the first tool call.** Add "close the run in a text-only turn" (nested: "hand back to the invoking command in its next turn") to the todo list as its own last item. Mark it done in the same turn as the last real work, never in a tool call of its own.
- Every exit goes through this step: shipped, nothing to do, a gate failing, blocked, refused, or waiting for my answer. A run that stopped early says where it stopped and what is on the branch, and names `/my-command:revive <thread id>` when the thread id is known.
- The first line states the outcome on its own. Detail follows.
- The last line, alone and written exactly once, is `RETURN /<command>`: the name this run was invoked under, with any namespace prefix.
- My messages, and recap prompts or system notices after a compaction, get a text-only reply before any more tool calls. A compaction boundary is a checkpoint, not an ending: say where the run stands, and restore the anchor if it was lost.
- After a `SendMessage` or `Agent` call returns, close in a message of your own. Their output is not this turn.
<!-- /include-block -->
