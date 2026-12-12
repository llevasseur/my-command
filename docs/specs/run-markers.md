---
type: spec
title: Run markers
description: The STEP and RETURN markers every command emits, so a recorded run's steps and a nested run's span are read from what the run stated rather than inferred from its prose.
tags: [process, commands, observability]
timestamp: 2026-08-09
updated: 2026-12-12
dirty: true
---

# Run markers

## Summary

A recorded run is read back by claude-proxy's commands eval, which places every
node of a transcript against the command's declared steps and totals the tokens
each step spent. Until now it had nothing to read but prose: it matched a step
number wherever the agent happened to mention one, and it had no signal at all
for where a nested run ended. Two markers close that. **`STEP <n>/<N>`** says
which step a run is entering. **`RETURN /<command>`** says where a run handed
control back.

Both are emitted from `src/shared/`, so the format lives in one file per marker
and cannot drift per command.

## The step marker

`src/shared/step-marker.md`, pulled into every command with
`<!-- include-block: shared/step-marker.md -->`. Commands in the gate's `MINIMAL` list (`/pr`)
are the exception: they have no `## Step …` headings and carry no include
([pr](../features/pr.md)).

**Format:** the word `STEP` in capitals, the number written in the `## Step …`
heading being entered, a slash, and the count of `## Step …` headings the
command declares — `STEP 2/6`, `STEP 0/7`, `STEP 1.5/6`. It goes on the first
line of the message that enters the step.

- `<n>` is the heading's own number, not a position in the file. A fractional
  heading keeps its fraction, and a command whose headings start at `Step 0`
  writes `0` for its first step.
- `<N>` is the number of `## Step …` headings in that command file, which is the
  same count the eval reports as `stepsDeclared`.
- A command with no `## Step …` headings has nothing to anchor against and emits
  no marker. It still carries the include, so a command that later gains step
  headings gets the marker without an edit.

**Why one include rather than one per step.** The snippet states the rule; it
does not carry a literal marker. A command with twenty steps holds one directive,
the format cannot diverge between two commands, and a step added tomorrow is
marked by the rule already present.

**The snippet writes `STEP <n>/<N>` with placeholders on purpose.** A command
file is itself part of a transcript, so a literal example with real digits in it
would anchor a step in every run that loaded the command.

## The return marker

Carried by `src/shared/closing-turn.md`, which every command already includes as
its terminal step. It needs no include of its own. A `MINIMAL` command states its own
`RETURN /<name>` in its prose, and the gate checks for that exact marker.

**Format:** the word `RETURN` in capitals, a space, then the name the run was
invoked under with its leading slash — `RETURN /task`, `RETURN /clean`, or
`RETURN /my-command:clean` where the invocation carried the plugin namespace. It
is the last line of the message that hands control back.

That message is the one place a nested run provably passes on its way out, which
is what makes the span exact. Without the marker a nested run's span ran to the
next nested invocation, or to the end of the transcript for the last one, so a
`/clean` nested under a `/task` was charged with everything `/task` did after
`/clean` returned.

## The nested handback, and why it is not a closing turn

**A nested inline run does not close — it hands back, and the marker rides that
handback.** The original rule said the marker sits on the last line of a
*closing turn*, defined as one message carrying text and zero tool calls. In
Claude Code a text-only assistant message ends the assistant's turn and returns
control to the user, so a command invoked inline by another ended its parent's
turn on the way out and stranded every step the parent still owed. Observed end
to end on this repo's PR #90: `/task` ran `/clean` and then `/pr` inline in one
session, `/clean`'s text-only close returned control before `/task` could invoke
`/pr`, and `/pr`'s returned control before `/task`'s worktree teardown and
closing report ever ran — a live run reading as abandoned with its remaining
steps still owed.

So the rule is stated per case, and `shared/closing-turn.md` names all three
along with how a run tells which it is in:

| Case | How the run knows | How it ends |
|---|---|---|
| Outermost | the user invoked it directly, as the prompt this turn answers | one message with text and **zero** tool calls |
| Nested inline | another command invoked it with the `Skill` tool in this session, and that parent has steps left | report + marker as text **in the same message as the parent's next tool call** |
| Subagent | dispatched with the `Agent` tool (`--sub`, a delegated unit) | one message with text and zero tool calls, like an outermost run |

The subagent case closes in its own text-only turn because its final message is
a report *to* the parent session rather than a turn *in* the parent's
conversation — nothing of the parent's is queued behind it, so spending the turn
strands nothing.

**The marker contract is unchanged by this.** It is still written exactly once,
still alone on the last line, and still carries whatever namespace prefix the
invocation carried. Only the message it rides differs, and it is never weakened,
deferred to a later message, or dropped because the turn continues — nested-span
attribution in claude-proxy's commands eval depends on it being exact.

## Why the snippets say so little

`src/shared/closing-turn.md` and `src/shared/step-marker.md` expand into every
command, and `/task` loads the closing turn three times through its nested
`/clean` and `/pr`. So they state the rules alone, and the reasons live here.

- **The anchor todo item.** The todo list is live session state that a
  compaction carries forward, and the prompt is not. Once a run is summarized,
  that item is the only record left that an outcome is still owed. A nested run
  anchors its handback instead, because a text-only turn would end its parent's
  turn. The anchor rule used to be a snippet of its own,
  `closing-turn-anchor.md`, placed near the top of every command. It now sits
  inside the closing turn, so one include carries the whole contract.
- **Resolve the anchor with the last real work, never alone (ADR 0022).** A run
  whose last scheduled action is a bookkeeping call ends on that call. The mark
  lands, the message meant to follow it never does, and the run records no
  outcome: the failure the anchor exists to prevent, arriving through the anchor.
  `PreToolUse` refuses the lone `TodoWrite`, and `Stop` refuses a final turn
  made only of bookkeeping or teardown.
- **Every prompt opens a task.** The transcript starts a new `## Task:` at each
  user message and writes `- done:` only from a reply with text and no tool
  call. A run that reads a mid-run message and keeps working leaves that task,
  and every task before it, without an outcome line. Inside a nested run too,
  the message is addressed to the session, not to whichever command holds it.
- **A compaction boundary is a checkpoint.** A session is likeliest to die just
  after a compaction, so the reply to the recap prompt is often the only outcome
  the run records. A run split across two transcripts counts as two runs, so a
  PR carried across a boundary with no close on either side reads as two
  abandoned runs.
- **`SendMessage` and `Agent` are tool calls.** A run whose whole job was
  answering another agent records nothing if that reply is the last thing it
  sends. A subagent's report belongs to its own session, not the dispatcher's.
- **The calls that swallow a close** are `ExitWorktree`, `worktree end`,
  `verify`, and a closing `gh` call: they sit at the end of a run and return
  quietly.
- **Keep naming the step in prose (ADR 0024).** The prose is the only reading
  left for a message that lacks the marker.

### The Stop hook asks for a missing return marker

The prose states the marker rule, and `src/hooks/stop.mjs` checks it.
`owedReturn()` reads the current prompt. If it was a typed slash command whose
loaded body states `RETURN /<command>`, a text-only close whose last line lacks
the marker is blocked once, with `RETURN /<name>` spelled out for that
invocation. The subject is the typed prompt, so the same invocation is never
asked twice. The hook ignores a follow-up question, a recap prompt, and a
command from outside this bundle. Like every gate it fails open.

## Limits, both deliberate

**The prose anchors stay.** Every transcript recorded before these markers
existed has none, and those runs must keep reading as they do. The eval matches
the marker first and falls back to the step number an agent narrates, so the
narration is the legacy path rather than dead weight — which is why the step
marker snippet requires the step to be named in words as well.

**A run that ends abnormally writes no return marker.** A crash, a kill, or a
context that runs out never reaches the closing turn, so that run's span still
runs to the end of the transcript exactly as it did before. The marker makes the
normal exit exact; it does not fix the abnormal one.

## What this unblocks and does not do

A nested run's cost lands in both its own total and its host's. Netting the child
out of the parent needed the child's span to have a known end, which the return
marker now gives it. Deciding whether the index should net it out, and doing so,
belongs to claude-proxy and is not part of this.

## Acceptance criteria

- [ ] `src/shared/step-marker.md` exists and is included by every
      `src/commands/*.md`.
- [ ] `src/shared/closing-turn.md` states the return marker.
- [ ] The emitted `STEP <n>/<N>` literal matches claude-proxy's `STEP_MARKER_RE`,
      and the emitted `<n>` is a step id the command declares.
- [ ] Neither snippet's own text matches either marker's pattern.
- [ ] `check-commands.sh` fails when a command drops the step marker include or
      the closing turn drops the return marker.
- [ ] `src/shared/closing-turn.md` names all three invocation cases and says how
      a run tells which it is in, and a nested inline run is told to hand back
      without spending a text-only turn.
- [ ] Every generated `commands/<name>.md` carries that expanded rule, and every
      `skills/<name>/SKILL.md` states it in its own words.
- [ ] `check-commands.sh` fails when any of those three surfaces drops it.
- [x] `src/shared/closing-turn.md` carries the todo-anchor rule, and
      `check-commands.sh` fails when it drops it.
- [x] `src/hooks/stop.mjs` blocks a command's text-only close that lacks its
      return marker, at most once per typed invocation.

## Related

- Spec: [Adding a command](adding-a-command.md)
- Spec: [Workflow gates](workflow-gates.md)
