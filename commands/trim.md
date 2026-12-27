---
description: Decide whether the current conversation is safe to compact, then provide focused /compact instructions
allowed-tools: Read, Grep, Glob, Bash(git:*), Bash(my-command-tools:*)
---

Assess whether the current conversation can be compacted without losing state needed to finish the user's task. This command is read-only: do not edit files, run mutating commands, or invoke other workflows.

This command adapts the context-compaction strategy introduced by Yujiang Li, Zhenyu Hou, Yi Jing, Jie Tang, and Yuxiao Dong in [*CompactionRL: Reinforcement Learning with Context Compaction for Long-Horizon Agents*](https://arxiv.org/abs/2607.05378) to an inference-time safety rubric for interactive coding sessions.

<!-- include-block: shared/step-marker.md -->
**Open the first message of each step with `STEP <n>/<N>`.** Copy `<n>` from the `## Step` heading as written (`1.5` stays `1.5`, and `0` stays `0`). `<N>` is the number of `## Step` headings in this command. A command with no `## Step` headings writes no marker.
Every step you enter gets its marker, a fractional one such as `2.5` included. Write it once per entry, including a re-entry after a correction, and still name the step in prose.
<!-- /include-block -->

## Rubric

Evaluate every gate against concrete evidence in the conversation and, when relevant, the live repository state:

- **C1 CLOSED:** The latest unit of work is complete. Nothing is mid-edit, mid-command, mid-tool sequence, mid-merge resolution, or awaiting a result.
- **C2 RECOVERABLE:** A replacement summary can preserve the original goal and acceptance criteria, user decisions and constraints, branch/worktree and dirty state, files changed and why, commands and tests run with their outcomes, confirmed findings, relevant failed approaches, unresolved risks or blockers, and the exact next action.
- **C3 PROGRESS:** Material progress has occurred since the last compaction, or since the conversation began if it has not been compacted.
- **N1 STUCK:** Recent work is cycling or repeatedly failing such that compressing it would hide useful negative evidence or make the same attempts likely.
- **N2 LIVE:** A process, tool call, conflict resolution, partial mutation, or requested user decision is still pending.
- **N3 VERIFIED:** Any work currently treated as complete has received the relevant verification. Answer N when verification is still required or its result is unknown.

Trimming is safe only when `C1=Y`, `C2=Y`, `C3=Y`, `N1=N`, `N2=N`, and `N3=Y`. Be conservative. Do not recommend compaction merely because the conversation is long.

## Start with the facts

Four of those gates are computable from this session's transcript, so do not argue them from memory — **run `my-command-tools trim` first** and read the fields. It answers C1's returned-calls half, C3, N1's repeat arithmetic, and N2, from the same library the workflow gates use. No key, no network call, no fail-open path: a computation that cannot be wrong has nothing to fail open from. MyCommand's ADR 0007 is why these never reach a classifier.

- `gates.<id>.answer` is `Y`, `N`, or `unknown`, and `gates.<id>.evidence` is the sentence to carry into your own evidence line.
- **`unknown` is an answer, not a failure.** C2 RECOVERABLE and N3 VERIFIED come back `unknown` always — they are judgements about meaning and sufficiency, and yours to make. So are the clauses marked `residual` inside C1 and N1: whether the session is mid-tool-sequence, and whether compressing would hide useful negative evidence. A gate the verb marks `partial` is half-answered, and you owe the other half.
- It prints **no verdict**. `verdict` is `null` by design: six gates decide `TRIM` against `CONTINUE` and two of them are not the toolkit's to answer.
- `transcript.read: false` means it found no transcript to read — pass `--transcript <path>`, or answer those gates yourself and say the evidence came from the conversation. `transcript.foreign: true` means the transcript may belong to a different run than the one you are judging.

## Response

First output exactly six evidence lines in this form:

```text
C1: Y/N -- <brief evidence>
C2: Y/N -- <brief evidence>
C3: Y/N -- <brief evidence>
N1: Y/N -- <brief evidence>
N2: Y/N -- <brief evidence>
N3: Y/N -- <brief evidence>
```

If any gate fails, finish with:

```text
CONTINUE -- <the smallest action that would make trimming safe>
```

If every gate passes, finish with `TRIM`, followed by a single copyable command:

```text
/compact <focused instructions tailored to this conversation>
```

The instructions must tell `/compact` to preserve the original goal, user constraints and decisions, current implementation and repository state, changed files, verification evidence, unresolved work, and exact next action. Tell it to discard superseded plans, repetitive tool output, completed narration, and failed approaches except for concise negative knowledge needed to prevent retries.

Emit the six lines and the verdict. <!-- include: shared/text-only-turn.md -->Deliver that report in this run's **closing turn** — the terminal step below — rather than alongside the tool call that precedes it.<!-- /include -->

Never claim that `/my-command:trim` performed compaction. `/compact` is a Claude Code built-in that only the user can invoke.

## Close the run in a text-only turn

<!-- include-block: shared/closing-turn.md -->
Only a message with text and zero tool calls ends the turn and records an outcome.

- **Typed by the user, or dispatched with the `Agent` tool:** after the last tool call returns, close in a text-only turn.
- **Invoked by another command with the `Skill` tool:** this run hands back without spending a text-only turn, which would strand the parent's remaining steps. Put the report and marker as text in the same message as the parent's next tool call.

Either way:

- Anchor it before the first tool call: make "close the run in a text-only turn" (nested: "hand back to the invoking command in its next turn") the last todo item. Mark it done alongside the last real work, never in a call of its own.
- Every exit closes this way: shipped, nothing to do, a failed gate, blocked, refused, or waiting for my answer. An early stop says where, what is on the branch, and `/my-command:revive <thread id>` when known.
- The first line states the outcome on its own. The last line, alone and written once, is `RETURN /<command>`, the name this run was invoked under, with any namespace prefix.
- Answer my messages, and recap prompts or notices after a compaction, in text before more tool calls: say where the run stands, and restore a lost anchor. A compaction is not an ending.
- A `SendMessage` or `Agent` result is not this close. Write your own.
<!-- /include-block -->
