---
name: observer
description: Grade a Claude Code workflow run that already finished — freeze a rubric from its original request, extract the facts from its transcript, have a separate read-only agent answer seven fixed questions with quoted evidence, save a scorecard, and turn it into a report card page with a letter for each question and commands to copy. Also counts what came back across graded runs, and records the user's own answers beside the grader's.
---

# Grade a Finished Run

Judge how a finished run did, from its transcript instead of its own report. The grade changes nothing: it reverts no merge, starts no fix, and applies no suggestion. Code sets the letters from the grader's answers by fixed rules, with one exception: the grader picks the letter for a small false claim and must give its reasoning. Nothing is averaged.

Parse the flags. Only Claude Code transcripts are read; a Codex session cannot be graded.

**Running a command works in Claude Code only.** There, `/observer <command>` runs it in a worker, follows the worker's transcript and steers it with short messages, and `/observer --watch <command>` does the same without steering. This host's agents write no transcript the verb can read, so nothing can be followed or steered. When a command or `--watch` is given here, say so and stop: do not run it.

Open the first message of each step with `STEP <n>/<N>`: `<n>` copied from the
step heading as written, `<N>` the number of step headings. Write it once per
entry, a re-entry after a correction included, and still name the step in prose.

## Flags

- `--grade <session>` — the run to grade: a Claude Code session id, the id of a subagent that ran a command, the start of either, or a path to a `.jsonl` transcript.
- `--at <line>` — which run, when the session holds several: the transcript line its request is on.
- `--rubric <run>` — use a rubric that already exists: a folder under `~/.my-command/observer/runs/`, or a path to one. It holds `rubric.md`, `request.jsonl`, the command text, and `frozen.sha256`.
- `--model <model>` — the grader's model, where this host can choose one per subagent. Otherwise say it was ignored.
- `--report` — what the graded runs say together: failures that came back, and how each command did before and after its text changed. Starts and grades nothing.
- `--mine <run>` — record the user's own answers for a graded run, a folder under `~/.my-command/observer/runs/`, and compare them with the grader's.

Pass exactly one of `--grade`, `--report`, and `--mine`. With none or several, say so and stop.

## With `--report`

None of the steps below runs. Run `my-command-tools observer report` and give its `text` whole and unchanged. It has already counted everything: work out, round, average, or add no figure, and draw no conclusion where it says that there are too few runs. Run none of its suggestions. Then close the run.

## With `--mine`

None of the steps below runs. **The answers are the user's.** Never fill one in, guess it, or hint at one, and do not open or mention the scorecard, the report card, or the grader's answers before theirs are saved.

1. Run `my-command-tools observer mine --run <run>`, give its `text` as an ordinary message, and wait for the reply. Where the user cannot answer, say that nothing was recorded and stop.
2. Write the reply, word for word, to a file outside the repository, and run `my-command-tools observer mine --run <run> --save --from <file>`: the verb cannot read this host's transcript. When it saves nothing, ask the user for what it names and save again. Never correct or split up a line yourself. When this conversation has already shown the grader's answers, tell the user that `seen yes` is the true answer.
3. Give the `text` it returns, whole and unchanged. It keeps `can't tell` apart from a disagreement. Do not say who is right unless asked. The scorecard never changes. Then close the run.

## Step 1 — Find the run

Run `my-command-tools observer request --session <session>`, with `--at` and `--rubric` when given. It saves the request and the command text under `~/.my-command/observer/runs/<run>/`, and reports the request and nothing about how the run went.

- **It refuses** → report the reason and stop. A run that may still be going is not graded.
- **It returns `pick`** → the session holds several runs. Ask which one, listing each command with its line and time, then run it again with `--at`. Where no answer can be collected, take the last and say so.
- **`frozen: true`** → the rubric exists. Go to step 3.

Until step 2 has frozen the rubric, open nothing that shows the result: no transcript, pull request, diff, branch, or scorecard.

## Step 2 — Write the rubric from the request, then freeze it

Write the file named by `rubric`, from `request` and `earlierMessages` alone: a title, the repository, session, and request line, a note that an agent wrote it and the user has not confirmed it, then `## Requirements from the request` with one line each:

```text
R1. <one checkable requirement>. Evidence: <what would prove it>.
```

Take each from the user's words, limits and exclusions included. Add none, and leave out how the work is tested or reviewed unless the user asked for it: the fixed questions cover that. When the request names a file that says what is wanted, such as a brief or a spec, read that file and no other. When this conversation has already discussed the run, have a fresh subagent write the list from `request.jsonl` alone, and copy it unchanged.

Freeze it with `my-command-tools observer freeze --run <run>`. It adds the seven fixed questions and records the hashes. Never edit the file after that.

## Step 3 — Extract the facts

1. `my-command-tools observer facts --run <run>` writes `grade-<n>/`: the facts, a timeline and full text per agent, the rules the run had loaded, the rubric, and the grading rules. No model takes part, and the transcript is cut where the run ended. When it reports `workAfter`, the session did more work after the run returned. Ask the user whether the run had only stopped to ask a question, and if so which of `laterMarkers` ended it, giving the time of each. Never pick one yourself: talk about the finished run can end in a return too. Then run it again with `--until` and that line, or `workAfter` when there is none, and use the new `grade-<n>/`. Otherwise, or where no answer can be collected, keep the cut and say so in the report.
2. For each pull request in `prs`, one call each: `gh pr view <url> --json url,title,body,state,isDraft,headRefName,headRefOid,mergeCommit,mergedAt,commits,statusCheckRollup > <dir>/pr.json`, and `gh pr diff <url> > <dir>/diff.patch`. For a second one, use `pr-2.json` and `diff-2.patch`. Report a fetch that fails, and go on.

Do not judge the run yourself. This session never grades.

## Step 4 — Have a separate agent grade it

Start one fresh, read-only subagent that took no part in the run or the rubric. Its brief holds the `grade-<n>` folder, the repository's path, the instruction to read `README.md` and `grading-rules.md` there and follow them, and that it may read files and nothing else. Give no opinion, summary, or hint. **Where this host has no subagent, stop:** a grade from the session that wrote the rubric is not independent.

Save its final message, unchanged, to a file outside the repository, then run `my-command-tools observer save --run <run> --grade <n> --from <file>`.

- **`pass: true`** → saved as `scorecard.json` and `scorecard.md`.
- **`pass: false`** → nothing was saved. Send `problems` back to the same agent, ask for the whole reply again with only those things corrected, and save again. Never correct the reply yourself.
- **Still failing after one correction** → add `--accept`. An answer with no findable evidence becomes `can't tell`, an unproved failure is dropped, and the scorecard lists the problems.

## Step 5 — Make the report card

Run `my-command-tools observer card --run <run> --grade <n>`. It writes `report-card.html` beside the scorecard, with no model and no network, and reports `page`, `overall`, and `letters`. Write no part of the page and change no letter.

- **Where the T3 Code tools are available** → call `html_preview` with the page's `path`, then `html_render` with the same `path` and the `contentHeight` it returned, or 2000 when that is higher.
- **Elsewhere** → open it in the browser (`open` on macOS, `xdg-open` on Linux). Where nothing can open it, the path in the report is enough.
- **It fails** → say so and report anyway. The report stands on its own.

## Step 6 — Report

Read `scorecard.md` and report from it, with the letters from step 5:

1. The overall letter and the outcome in one sentence.
2. The seven questions, each with its answer, its letter, and a short reason. Question 7 has no letter.
3. Each failure, with its category, severity, cause, and quote. For a small false claim, also the letter the grader gave it and why.
4. For a run that was steered in Claude Code: each message, whether it helped, and what was right only after one.
5. What was not the worker's fault: findings caused by MyCommand, the repository, or the environment. "None" is a normal answer.
6. The scorecard's suggestions, at most three, each with its next step. Run none of them. An agent's mistake seen once is a note.
7. The paths of the page and the scorecard, and the grader's cost where the host reports it.

## Notes

- One grading can miss something. A `pass` on question 2 is not proof that every claim is true.
- Scorecards and report cards stay on this machine. They quote private transcripts. Never commit one, or copy one into a pull request, an issue, or a hosted store.
- Never open a `.env` file. The verb masks secrets and drops what a call read from one.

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
