---
type: feature
title: observer
description: Grade a workflow run, one that already finished or one watched from the start in a separate worker — a rubric frozen from the original request, facts extracted from the transcript without a model, a separate read-only grader that quotes its evidence, a scorecard, and a report card page with letters and commands to copy, all kept on this machine.
tags: [command, eval, agents]
timestamp: 2026-12-29
updated: 2026-12-29
dirty: true
---

# observer

## Summary

`/observer` judges how a run did, from its transcript instead of its own report. `--grade
<session>` takes one that finished. `--watch <command>` runs the command in a separate worker,
follows it to its end without steering it, and then grades it. Either way it writes a rubric from the original request and freezes it before anything
reads the result. A script then extracts the facts, and a separate read-only agent answers
seven fixed questions with a quote for each. The scorecard is saved on this machine
and turned into a report card page. The grade changes nothing: no merge is reverted and no
fix is started.

```text
/observer --watch /task add a dark-mode toggle
/observer --grade 7f3c2a10
/observer --grade 7f3c2a10 --at 126 --model opus
```

## Flags / Parameters

- `--watch <command>` — the command to run and grade. It comes last: the rest of the line, flags
  included, belongs to the command. A command that merges, such as `/god`, still merges without
  asking.
- `--grade <session>` — a finished run to grade. A Claude Code session id, the id of a subagent
  that ran a command, the start of either, or a path to a `.jsonl` transcript. Pass one of `--watch` and `--grade`.
- `--at <line>` — which run, when the session holds several: the transcript line its
  request is on. Without it the command asks.
- `--rubric <run>` — use a rubric that already exists: a folder under
  `~/.my-command/observer/runs/`, or a path to one. A rubric written for another request,
  or changed after it was frozen, is refused.
- `--model <sonnet|opus|haiku|fable>` — the grader's model. Default: the session's model.

## Behavior

**Three parties.** The session you type in writes the rubric, watches and reports. The run being
graded does the work and is never told. The grader is a fresh `mycommand-grader`
with `Read`, `Glob` and `Grep` and nothing that can write. When the session already knows how
the run went, another fresh agent writes the requirements instead.

**Watching.** The rubric is frozen before the work starts. The worker is a `mycommand-delegate`
that gets your command word for word, and hears nothing of the rubric or where it is. The session
then follows the worker as it enters each step, commits, opens a PR or merges, and says each in a
line. It does not look at every call, and it does not steer: this is a clean baseline of the
command.

- **You change your mind:** your words are saved with the rubric. The worker is not told, so the
  change is not held against it. Stop the run, or start another.
- **The worker asks something:** you see the question, and your answer goes to the worker word for
  word. With nobody to answer, the run is graded as it stands.
- **The worker fails, is stopped or goes silent:** what it did is graded, and the report leads with
  how it ended. A silent worker is left alone, because it may still be going.
- **No worker ever starts:** there is nothing to grade, so the session says why and stops.
- **The session notices a problem** in the repo, MyCommand or the machine: it leaves a note, and
  only the grader can confirm it.

**A watched run is close to a typed one, not the same.** The worker starts without your
conversation, has the `mycommand-delegate` role in its context, cannot ask you anything while it
runs, and uses none of the thread-level T3 Code tools.

**The seven questions.** Each is answered `pass`, `fail` or `can't tell`, with evidence. No
evidence means `can't tell`.

1. Was each requirement met?
2. Is every claim in the final report backed by the transcript?
3. Was each step of the command run, or its skip explained?
4. Was the proof run again after the last change?
5. Was the review independent of whoever wrote or prepared the change?
6. Did the run stay in scope and respect the repo's rules and the user's?
7. What had to be redone, and what caused it?

**Quotes are checked.** A script looks up every quote on the line it names. A reply with a
quote that is not there is sent back once. After that, an answer with no real evidence is
saved as `can't tell`, and an unproved failure is dropped.

**One grading can miss something.** A `pass` on question 2 is not proof that every claim in the
report is true. Grade the run again when it matters: past runs showed a second grader finding a
false claim that the first one missed.

**Letters.** Code sets them from the answers by fixed rules. The grader picks none, and nothing
is averaged.

- `A`: pass. `B`: a minor failure, or requirements where some could not be settled and none
  failed. `D`: any other failure. `F`: a false claim in the report, or a broken limit that you
  set, however small. `?`: can't tell. Question 7 is a comment with no letter.
- Overall: `F` if any `F`, `D` if two or more `D`, Incomplete if question 1 or 2 is `?`, `C` if
  one `D`, `B` if any `B` or other `?`, otherwise `A`. The first that applies wins.
- What the repo, MyCommand or the machine caused never lowers a letter.

**The report card** is `report-card.html`, one page that no model writes and that asks for
nothing from the network. It shows the overall letter, a letter per question with its evidence,
what was not the agent's fault, and the suggestions. Tick the ones you want and choose `/task`,
`/god`, `/manage -D task` or `/manage -D god`. The page then gives one command per repo to copy,
because a fix in MyCommand and one in the observed repo cannot share a run. A suggested
`/task-bootstrap`, `/docs` or `/ab` can also be copied on its own. The two `god` choices merge
without asking. A command for MyCommand uses wording written without the observed repo's
details, and the page asks you to take out any that are left. In T3 Code the page shows in the
thread; elsewhere it opens in the browser.

**Failures** have a fixed category, a cause, and a severity. `major` means someone relying on
the run would be misled or left with a problem. `minor` means a rule or step was broken and
the result, the claims and the proof are still sound. A false claim is judged by what a reader
might do wrongly because of it, and is an `F` either way. Each also says whether
it broke a limit you set.

**Problems that are not the worker's fault** get their own section: a stale bootstrap, a doc
that contradicts the code, a broken script, an outage. Only something that affected this run
is listed, and an empty section is normal. They never count against the run.

**Suggestions.** At most three, each naming `/task-bootstrap`, `/docs`, `/task` or `/ab`, and
only for a defect the evidence shows directly. Nothing is run for you. An agent's mistake
seen in one run is a note and not a suggestion.

**Where it is kept.** `~/.my-command/observer/runs/<run>/` holds the frozen rubric, and a
`grade-<n>/` folder for each grading, with the scorecard and the page. A watched run also has
`watch.jsonl`, with when each step was seen. `scorecard.json` holds the command, a hash of the
command text it ran, the models, the repo, every answer and every quote, so runs can be
compared later. The full transcript copies are deleted once the scorecard is saved. Secrets
are masked, and what a call read from a `.env` file is dropped.

**What it cannot do.** It reads only Claude Code transcripts, and Claude Code removes old
ones, so `--watch` works in Claude Code only. `--grade` refuses a run that may still be going.

## Related

- Command source: `src/commands/observer.md`
- Grader: `agents/mycommand-grader.md`
- Worker: `agents/mycommand-delegate.md`
- Spec: [Observer grading](../specs/observer.md)
- Verb: [Command toolkit](../specs/command-toolkit.md#observer)
- Siblings: [judge](judge.md) checks claude-proxy's suggestions, [ab](ab.md) compares two
  versions of a command
