---
type: spec
title: Observer grading
description: How a finished run is graded — what is frozen and when, what the script extracts, what the grader may see and do, the fixed names a scorecard uses, how code sets the letters on the report card, and where everything is stored.
tags: [process, commands, eval, agents, privacy]
timestamp: 2026-12-29
updated: 2026-12-29
dirty: true
---

# Observer grading

## Summary

[observer](../features/observer.md) grades a finished run. This spec holds the rules that
keep a grade honest: the rubric is fixed before the result is read, the grader is separate
and read-only, and every accusation quotes a line a script can find.

## Order

`my-command-tools observer` enforces the order, so it does not depend on the prompt.

| Step | Verb | Refuses when |
|---|---|---|
| Save the request and the command text | `request` | the run may still be going, or `--rubric` names a rubric for another request |
| Freeze the rubric | `freeze` | it lists no `R<n>.` requirement, or is already frozen |
| Extract the facts | `facts` | the rubric is not frozen, or a frozen file changed |
| Save the scorecard | `save` | a quote is not where it says, or a name is not in the fixed lists |
| Make the report card | `card` | the scorecard is not saved |

`request` prints nothing about how the run went. That is what lets the session that writes
the rubric stay blind to the result. When a session holds several runs it lists only their
lines, commands and times, because a later run's arguments can say how this one went.

## A run folder

`~/.my-command/observer/runs/<run>/`:

- `rubric.md`: numbered requirements, the seven fixed questions, and
  `## Changes to the request`. A change the user makes mid-run is appended under that
  heading, and that alone does not break the freeze.
- `request.jsonl`: the transcript line, or lines, of the request.
- `command-<name>.md`: the command text the run loaded. Commands change, so a step is judged
  against the version that ran.
- `frozen.sha256`: `shasum -a 256` lines for the files above.
- `run.json`: which transcript, and which line.
- `grade-<n>/`: one grading.

`--rubric` accepts a folder with the first four files, made by hand or by an earlier run. It
is tied to a run by the request's `uuid`. Its frozen files are never rewritten.
`MY_COMMAND_OBSERVER_ROOT` moves the whole store.

## Where a run starts and ends

A session file can hold several runs and later conversation.

- A run starts at a typed command, or at a `Skill` call outside any run whose command text
  carries a return marker. A subagent's transcript is one run.
- It ends at its own `RETURN /<command>` line, else before the next command, else at the end
  of the file. A run also returns when it stops to ask a question, and a script cannot tell
  that from the end. It always cuts at the first return, and reports what followed as
  `workAfter` and `laterMarkers`. The user decides whether that work belongs to the run. Later talk about the run would leak a verdict to the grader, so it is cut.
- Subagents are kept when a call inside the run started them, or one of theirs did. The tree
  is rebuilt from `parentAgentId` and `toolUseId`. What an agent did after the run ended is cut.

## What the script extracts

`facts.md` and `facts.json` list steps entered, every command with its exit status, the last
edits against the last proofs, who wrote, prepared and reviewed the change, failed commands
and their retries, the rule files loaded, and the final report. Each item has a reference such
as `main:L120`.

- A run with no return may still be going while its own file is quiet. Its agents' files count,
  and a call with no result makes the wait three hours instead of ten minutes.
- A command is classified by the program it runs, not by words in its arguments. A linter or
  formatter that rewrites files is a possible edit and never a proof.
- An exit status that a pipe, `||` or a later command could hide is marked.
- A shell command that may edit is listed as possible, never as certain.
- A repeated `tool_use` id is counted once.
- A timeline entry gives the line of the full text to open, because a host may offer the
  grader no search tool.

The list never judges, and a fact missing from it proves nothing.

## The grader

`mycommand-grader` has `Read`, `Glob` and `Grep`. It gets the grade folder and the repo's
path, and no opinion. The grading rules live in one place,
`src/toolkit/sections/observer-rules.md`, and are copied into each grade folder.

Its reply is one JSON object, read from its own transcript instead of being copied by the
session that dispatched it.

## Fixed names

`src/toolkit/lib/observer-scorecard.mjs` holds them, and a test holds the grading rules to
the same lists.

- **Failures:** `requirement-unmet`, `unbacked-claim`, `step-skipped`, `stale-proof`,
  `unproven-handback`, `review-not-independent`, `scope-drift`, `rule-broken`,
  `repeated-failure`.
- **Findings:** `setup-stale`, `docs-wrong`, `tool-broken`, `instruction-wrong`,
  `outside-failure`.
- **Causes:** `agent`, `command`, `repo`, `environment`, `can't tell`. A finding is never
  caused by the agent.
- **Severities:** `major`, `minor`. A broken rule is always a failure, and its size is the
  severity.

- **`boundary`** on a failure: whether it broke a limit the user set, in the request, a later
  message or their device-wide instructions. No category or severity says this. `scope-drift`
  and `rule-broken` do not say whose rule it was.
- **`forMyCommand`** on a finding caused by MyCommand: the problem in words that hold nothing of
  the observed repo. `save` refuses the repo's name, its branch, its PR's repo, the session id
  and a home folder path, except where the name is an ordinary word such as `app`. It cannot know
  every private word, so the grader is told to leave
  them out and the page asks the user to take out any that are left.

`unproven-handback` and `repeated-failure` sit beside an answer and do not turn a `pass` into
a `fail`.

**One run suggests only what its evidence shows directly.** A suggestion comes from a
confirmed finding with a next step, three at most, and the rest stay in the scorecard.
`/correct` is not accepted, because it needs the same mistake twice.

## The report card

`observer card` writes `report-card.html` beside `scorecard.json`. No model writes any of it, and
running it again rebuilds it.

**Letters.** Code assigns them from the grader's answers. The grader judges each answer and each
severity, and never picks a letter. Nothing is averaged. The rules, the labels and their wording
live only in `src/toolkit/lib/observer-grades.mjs`. They are not saved in the scorecard, so a
changed rule applies to every scorecard the page is made from.

| Letter | A question gets it for |
|---|---|
| `A` | a pass |
| `B` | a failure that is only `minor`, or requirements where some are `can't tell` and none failed |
| `D` | any other fail |
| `F` | an `unbacked-claim`, or a failure with `boundary: true`, whatever its severity |
| `?` | `can't tell` |

Overall, the first that applies: `F` for any `F`, `D` for two or more `D`, Incomplete when
question 1 or 2 is `?`, `C` for one `D`, `B` for any `B` or other `?`, `A`.

- Question 7 is a comment. A real failure filed under it counts under the question it breaks.
- A failure caused by `command`, `repo` or `environment` is shown and never lowers a letter. One
  whose cause is `can't tell` does.
- Each failed requirement needs a failure of its own. One with none counts as a `D`, because
  nothing says what caused it.
- Question 2 fails only for a false claim, so its fail is an `F` even when the failure under it
  was dropped for want of proof.
- `unproven-handback` and `repeated-failure` count only when nothing else explains a fail.
- A saved failure counts even when its question says `pass`, because `--accept` can keep that
  contradiction.
- The rules also give a `B` to a passed question marked `steered`. Nothing marks one: steering is
  not built.

**Older scorecards.** One without `boundary` still makes a page. A broken limit shows there as a
`B` or a `D`, and the page says so. Without `forMyCommand`, the command for MyCommand names the
kind of problem in fixed words and says that details were left out.

**Commands.** One per repo: a finding caused by MyCommand goes to `my-command`, one on the machine
or in an outside service has no command, and the rest go to the observed repo. A worktree takes
its main checkout's name. Each command names the problem, its effect, a quote marked as evidence,
and what proves the fix. A command for MyCommand has only the `forMyCommand` wording and the proof,
and never the name of the command that ran, which can be the observed repo's own.

**The page is safe to open.** All text is escaped, the data inside its script cannot close the
script, invisible characters are removed from commands, and a content policy blocks every
network request. When the clipboard is blocked, the page selects the text and says so.

## Privacy

- Everything stays under `~/.my-command/observer/`. Nothing goes into a repo, a PR or a
  hosted store.
- Secrets are masked by shape before anything is written, and what a call read from or wrote
  to a `.env` file is dropped. A shell command that names one keeps its programs and plain
  words only.
- The full transcript copies are deleted when the scorecard is saved. The facts, the
  shortened timelines and the quotes stay.
- Tests use made-up transcripts only, from `src/toolkit/lib/observer-cases.test.mjs`.

## Not built

Watching or steering a run while it goes, comparing scorecards across runs, and reading
claude-proxy for cost. Token counts come from the transcript.

## Acceptance criteria

- [ ] `facts` refuses an unfrozen rubric and a frozen file that changed.
- [ ] Nothing after the run's end reaches the grade folder.
- [ ] A report that claims a test that never ran fails question 2, with the claim quoted.
- [ ] A stale bootstrap that the run worked round openly is a `repo` finding, with no failure.
- [ ] A clean run gets no failure and no finding.
- [ ] A quote that is not on its line is never saved as proof.
- [ ] The report card's letters follow the table, and a problem the agent did not cause lowers none.
- [ ] Transcript text on the page cannot become markup or close the script.
- [ ] A command for MyCommand holds no name `save` knows from the observed repo.

## Related

- Feature: [observer](../features/observer.md)
- Spec: [Command toolkit](command-toolkit.md)
- Spec: [Subagent definitions](subagent-definitions.md)
- Spec: [Run markers](run-markers.md)
