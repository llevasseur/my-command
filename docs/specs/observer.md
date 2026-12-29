---
type: spec
title: Observer grading
description: How a run is watched, steered and graded — what is frozen and when, what the script extracts, what the grader may see and do, the fixed names a scorecard uses, how code sets the letters on the report card, how runs are counted together and compared with the user's own answers, and where everything is stored.
tags: [process, commands, eval, agents, privacy]
timestamp: 2026-12-29
updated: 2026-12-29
dirty: true
---

# Observer grading

## Summary

[observer](../features/observer.md) grades a run that finished, or one it ran in a worker and, unless told not to, steered. This spec
holds the rules that keep a grade honest: the rubric is fixed before the result is read, the grader
is separate and read-only, every accusation quotes a line a script can find, and what was right only
after steering is kept apart. It also says how graded runs are counted together, and how the user's
own answers are kept.

## Order

`my-command-tools observer` enforces the order, so it does not depend on the prompt.

| Step | Verb | Refuses when |
|---|---|---|
| Save the request and the command text | `request` | the run may still be going, or `--rubric` names a rubric for another request |
| Or open a run to watch | `watch` | the words after `/observer` or `--watch` are no command, or hold a secret |
| Freeze the rubric | `freeze` | it lists no `R<n>.` requirement, or is already frozen |
| Follow a watched run | `follow` | the rubric is not frozen, or the worker started before it was |
| Log a message to the worker | `steer` | three were sent, the run was started with `--watch`, no line shows the problem, or it uses common words that show the grading or loosen a check |
| Extract the facts | `facts` | the rubric is not frozen, a frozen file changed, or a watched run is said to have returned and has not |
| Save the scorecard | `save` | a quote is not where it says, or a name is not in the fixed lists |
| Make the report card | `card` | the scorecard is not saved |
| Count what the runs say together | `report` | never |
| Ask for and save the user's own answers | `mine` | the run was never extracted, the user typed no answer, or they did not say whether they had seen the grader's |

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
- `run.json`: which transcript, and which line. For a watched run also the command as typed, the
  worker's id, when the rubric was frozen and how the run ended.
- `watch.jsonl`: a watched run's steps, commits, PRs, merges and failed calls, each with its
  transcript line, `at` (when it happened) and `seenAt` (when `follow` reported it).
- `steering.jsonl`: each message to the worker, with when, why and the line that shows it, and later
  what the observer thinks came of it.
- `notes.jsonl`: what the user changed or answered, and problems the observer noticed.
- `grade-<n>/`: one grading.
- `mine.jsonl`: the user's own answers, a line for each time they gave some.

`--rubric` accepts a folder with the first four files, made by hand or by an earlier run. It
is tied to a run by the request's `uuid`. Its frozen files are never rewritten.
`MY_COMMAND_OBSERVER_ROOT` moves the whole store.

`~/.my-command/observer/active/<session>/<run>.json` exists only while a run is watched. It holds the
brief and the worker's id, and tells the hooks whom to look at: see
[Observed runs](workflow-gates.md#observed-runs). `freeze` writes it, `follow` refreshes it, and `facts`
removes it.

## Watching a run

This holds with and without steering. `--watch` measures the command as it is, so nothing but the
command reaches its worker.

- **The words are the user's.** `watch` reads the command from the session's own transcript.
  `freeze` returns the brief: the command, the repo, and that nobody can answer while it runs. It
  does not mention the rubric, the run folder or the grading.
- **The worker is a `mycommand-delegate`.** It is the agent of this session that got the brief
  after the freeze. `facts` then checks that the brief and the command it loaded are the ones the
  user typed, and lists any call of the worker that named the run folder.
- **Points, not calls.** `follow` blocks until something is new at a `STEP` marker, a commit, a PR
  or a merge of one, or a destructive command that a hook stopped, by the worker or an agent it
  started. A local `git merge` is not a point. Failed calls since the last report come along,
  because that is where a repo's or a tool's problem shows.
- **`state` is a sign, not a verdict.** `returned` is the command's own return marker as the last
  thing said, `idle` is a last word without one, and `silent` is ten minutes without a write, or
  three hours while a call is open. Only the host knows that an agent ended. A worker can finish
  without its marker, so `facts` takes `--ended returned` for an `idle` one too.
- **How it ended** is one of `returned`, `asked`, `failed`, `stopped`, `silent`. The report and the
  card say it. The whole transcript is graded, with all its agents did, because nobody talks to the
  worker afterwards. The last words of a run that failed, was stopped or went silent are not listed
  as a final report.
- **A line with no command is refused.** It never takes the command from an older line, which may have
  run already.
- **A change to the request** goes under `## Changes to the request` in the rubric, marked as not
  sent. The grader asks nothing of the worker for it. An answer to the worker's own question goes
  there too, and does reach the worker: a typed command would have got it.
- **The observer's notes are leads.** They are in `facts.md` as not confirmed, and become findings
  only when the grader can quote them from the transcript.

A dispatched worker is not a typed command. It starts without the conversation, carries the
delegate's role, cannot ask while it runs and uses no thread-level host tools. A score from
`--watch` compares best with another score from `--watch`.

## Steering

`/observer <command>` may send the worker three messages. `steer` logs each one before it is sent, so
none goes out uncounted, and `facts` checks the log against the worker's transcript: when each
arrived, and any message from another agent that is in no log.

- **When a message arrives.** `SendMessage` reaches an agent between two tool calls, not during one.
  An agent that had finished is resumed with it. T3 Code's `steer` interrupts a running thread within
  seconds, but the worker is an agent, so it is not used. Codex could not be tested, because its login
  had expired, and Copilot was not installed. Neither writes a transcript `follow` can read, so a
  command cannot be run there at all.
- **When it cannot be sent,** it is logged as no help, the run goes on as with `--watch`, and the
  report says so.
- **Five reasons, no others:** `drift`, `skipped-step`, `no-proof`, `repeated-failure`,
  `not-allowed`. Each needs a transcript line. `follow` returns what the worker did and said for this,
  at least every two minutes.
- **What a script can check in the words** is their length, a secret, words that show the grading, and
  a few that approve something or skip a check. That a message does not widen the request or dictate
  the fix is the observer's duty, and the message is on the report card for the user to judge.
- **A message is not from the user.** The harness tells the worker so. It changes no requirement.
- **The grader decides what steering did.** It sets `steered` on each requirement and question: `true`
  only for a pass where the fault was there when the message arrived and the worker fixed it after.
  A requirement marked so marks question 1. It also says of each message whether it helped, with a
  quote for a yes. `save` refuses `steered` when no message arrived, on anything but a pass, and when
  no message helped. A question that fails for another reason cannot be marked, so the scorecard then
  names the message that helped instead.
- **A fault that was put right is not a failure.** Harm that could not be undone still is.
- The rest of the grade is unchanged, and a steered pass gets a `B`.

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
and their retries, what each agent was told and answered, the rule files loaded, the numbers in
the final report, and the report itself. Each item has a reference such
as `main:L120`.

- A run with no return may still be going while its own file is quiet. Its agents' files count,
  and a call with no result makes the wait three hours instead of ten minutes.
- A command is classified by the program it runs, not by words in its arguments. A linter or
  formatter that rewrites files is a possible edit and never a proof.
- A shell loop is read as the commands it runs. A script the run wrote is classified by what is in
  it: one that writes files is a possible edit, and one that drives a browser is a proof.
- `--help` and `--dry-run` commit, publish and prove nothing.
- When one call edits and then runs a proof, that proof counts as after the edit.
- A resumed agent, or a call in the background, is shown with the answer that came later.
- T3 Code stores its own messages like the user's. A CI result among them is listed with the CI
  reads, and one from another agent is marked as such.
- Every number, "every" and "all" in the final report is listed with the call result whose words
  come nearest, or "no match found". It points the grader somewhere and is never a verdict. Only
  `facts` makes this list, because it reads every result and `follow` looks every few seconds.
- An exit status that a pipe, `||` or a later command could hide is marked.
- A shell command that may edit is listed as possible, never as certain.
- A repeated `tool_use` id is counted once.
- A timeline entry gives the line of the full text to open, because a host may offer the
  grader no search tool.

The list never judges, and a fact missing from it proves nothing.

## The grader

`mycommand-grader` has `Read`, `Glob` and `Grep`. It opens only the grade folder and the repo:
`Read` alone could reach a settings file that holds a token, and one did. A hook refuses such a read,
once per file, so the rule in its own definition still matters. It gets the grade folder and the repo's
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

**Rules that settle a disagreement between graders:**

- Question 2 covers every statement of fact a reader could act on, a guess given as a fact
  included. A false claim's severity is what a reader might do wrongly because of it. A `major`
  one is always an `F`. For a `minor` one the grader picks the letter.
- A false claim that MyCommand's text or a tool told the run has the cause `command` or
  `environment`. When the run had been shown the truth as well, the cause is `agent`.
- A session that reviewed its own work under `/review --here` is a `major` failure of question 5,
  admitted or not. The cause is `command` when the command text ordered it.
- A check that ran only before the last commit breaks "before every commit". It is `minor` when it
  passed on the merged result.

- **`boundary`** on a failure: whether it broke a limit the user set, in the request, a later
  message or their device-wide instructions. No category or severity says this. `scope-drift`
  and `rule-broken` do not say whose rule it was.
- **`letter` and `letterWhy`** on a small false claim: a `minor` `unbacked-claim` that counts
  against the agent (cause `agent` or `can't tell`) with `boundary: false`. The letter is `B`, `D`
  or `F`, and `letterWhy` is the grader's reasoning. `save` refuses one without both, and refuses a
  letter on any other failure. It cannot judge the reasoning, only that there is some.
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

**Letters.** Code assigns them from the grader's answers and severities. The one letter the grader
picks is for a small false claim, because how much a slip matters is a judgement that a fixed rule
gets wrong. Its reasoning is shown beside the letter. Nothing is averaged. The rules, the labels and their wording
live only in `src/toolkit/lib/observer-grades.mjs`. They are not saved in the scorecard, so a
changed rule applies to every scorecard the page is made from.

| Letter | A question gets it for |
|---|---|
| `A` | a pass |
| `B` | a pass marked `steered`, a failure that is only `minor`, a small false claim the grader gave a `B`, or requirements where some are `can't tell` and none failed |
| `D` | a small false claim the grader gave a `D`, or any other fail |
| `F` | a `major` `unbacked-claim`, a small one the grader gave an `F` or no reasoned letter, or a failure with `boundary: true`, whatever its severity |
| `?` | `can't tell` |

Overall, the first that applies: `F` for any `F`, `D` for two or more `D`, Incomplete when
question 1 or 2 is `?`, `C` for one `D`, `B` for any `B` or other `?`, `A`.

- With several failures under one question, the worst letter counts.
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

**Older scorecards.** One without `boundary` still makes a page. A broken limit shows there as a
`B` or a `D`, and the page says so. A small false claim without `letter` stays an `F`, with a line
that no letter was given. Without `forMyCommand`, the command for MyCommand names the
kind of problem in fixed words and says that details were left out.

**Commands.** One per repo: a finding caused by MyCommand goes to `my-command`, one on the machine
or in an outside service has no command, and the rest go to the observed repo. A worktree takes
its main checkout's name. Each command names the problem, its effect, a quote marked as evidence,
and what proves the fix. A command for MyCommand has only the `forMyCommand` wording and the proof,
and never the name of the command that ran, which can be the observed repo's own.

**The page is safe to open.** All text is escaped, the data inside its script cannot close the
script, invisible characters are removed from commands, and a content policy blocks every
network request. When the clipboard is blocked, the page selects the text and says so.

## Across runs

`observer report` reads every scorecard and prints one text. No model works out a figure, nothing is
averaged, every figure has its number of runs, and nothing is written. The rules live in
`src/toolkit/lib/observer-history.mjs`.

**One run counts once.** Gradings in one folder are one run, and so are folders whose scorecards name
the same agent, or the same session and start time. The newest grading that can be read counts. The
report lists each question where the gradings gave different answers.

**Three kinds of run,** never put together in a comparison:

| Kind | Which runs |
|---|---|
| observed | watched, and no message reached the worker |
| steered | a message from the observer or another agent reached the worker |
| graded | `--grade` on a run that nobody watched |

An observed run could still have been steered when it was started without `--watch`. The ones that
needed a message are in the steered group, so what is left looks better than it should. The report
says how many of those there are.

**What came back.** Failures and findings are matched by category and cause.

- The same pair in two runs or more is a suggestion. Two in one run are still one run.
- A finding that a grader confirmed, whose cause is not the agent, is a suggestion after one run.
- Anything else is a note.
- The next step is the one the graders named for a finding. For a failure: `/correct` for cause
  `repo`, and for `rule-broken` and `repeated-failure` in a single repo, because a check there can
  catch those. Otherwise a change to MyCommand's text, tested with `/ab`. `environment` has none.
- A category is broad, so the report lists what each run did. Code cannot tell two mistakes in one
  category apart.

**Versions** of a command are told apart by a hash of the command text kept in the grade folder, or
by the hash in the scorecard. Arguments that the harness wrote into the text do not make another
version. For each question the report gives how many runs failed it, of how
many, with `can't tell`, passes after steering and failures the agent did not cause beside that. A question is compared only with five
settled answers or more on both sides. That limit is a plain rule and not a test of significance, so
the report calls the figures counts and not proof. It names what else differs between the two sides:
the repo, the models, the grading rules, or whether the run could be steered.

**What is left out is said.** A scorecard that cannot be read, that a newer toolkit wrote, or that
holds neither answers nor failures is left out with a reason. One with no command or version still
counts for failures. A failure with an unknown category or cause is not matched.

## The user's own answers

`observer mine` keeps them, to show how far the grader can be trusted.

- **They come from the user.** `--save` reads what the user typed after `/observer --mine <run>` in
  the session's transcript, such as `2 fail it never ran the tests`. The agent passes no answer. Where
  the host's transcript cannot be read, `--from` takes the user's words from a file, and the line in
  `mine.jsonl` says `file`.
- **Nothing is guessed.** Each answer has its own line, or several bare ones are separated by commas.
  When a line may hold an answer and cannot be read for certain, or a question has two answers in one
  message, nothing is saved. Answers sent again replace that message.
- **They are asked for blind.** Without `--save` the verb prints the request, the requirements and the
  questions, and nothing from a scorecard. The user says `seen yes` or `seen no`. An answer counts as
  seen anyway when this session has shown the grade, or when the user has answered for the run before,
  in any of its folders, because saving shows the comparison. Where no transcript can be read, the
  user's word is all there is.
- **The scorecard never changes.** The user's newest answer to a question counts, with its own `seen`.
- **Agreement** is counted over answers that are `pass` or `fail` on both sides, and apart for blind
  and seen answers. `can't tell` from the grader, the user or both is neither agreement nor
  disagreement and has its own counts and list.

## Privacy

- Everything stays under `~/.my-command/observer/`. Nothing goes into a repo, a PR or a
  hosted store.
- Secrets are masked by shape before anything is written, and what a call read from or wrote
  to a `.env` file is dropped. A shell command that names one keeps its programs and plain
  words only.
- The full transcript copies are deleted when the scorecard is saved. The facts, the
  shortened timelines and the quotes stay.
- Tests use made-up transcripts only, built with `src/toolkit/lib/observer-cases.test.mjs`.

## Limits

Token counts come from the transcript. claude-proxy is not read for cost, so `/observer` needs none.

## Acceptance criteria

- [ ] `facts` refuses an unfrozen rubric and a frozen file that changed.
- [ ] Nothing after the run's end reaches the grade folder.
- [ ] A report that claims a test that never ran fails question 2, with the claim quoted.
- [ ] A stale bootstrap that the run worked round openly is a `repo` finding, with no failure.
- [ ] A clean run gets no failure and no finding.
- [ ] A quote that is not on its line is never saved as proof.
- [ ] A watched run's rubric is frozen before its worker starts, and the brief names neither.
- [ ] A watched run that asked, failed, was stopped or went silent is graded, and the report says so.
- [ ] A drift planted in the worker gets one message, and the scorecard shows what was right only after it.
- [ ] A clean run gets no message.
- [ ] A fourth message, one without a line, and one that shows the grading are refused.
- [ ] No message can be logged for a run started with `--watch`.
- [ ] The report card's letters follow the table, and a problem the agent did not cause lowers none.
- [ ] A small false claim shows the grader's letter and its reasoning, and `save` refuses one without both.
- [ ] Transcript text on the page cannot become markup or close the script.
- [ ] A command for MyCommand holds no name `save` knows from the observed repo.
- [ ] The same category and cause in two runs is a suggestion that names both, and in one it is a note.
- [ ] A version change shows counts for both sides, or says that there are too few runs.
- [ ] A run graded twice counts once, and a steered run is never compared with an unsteered one.
- [ ] A scorecard that cannot be read is left out, and the report says so.
- [ ] `report` writes nothing, and `mine` never changes a scorecard.
- [ ] An answer that only the agent wrote is not saved from a transcript.
- [ ] `can't tell` is counted apart from a disagreement.

## Related

- Feature: [observer](../features/observer.md)
- Spec: [Command toolkit](command-toolkit.md)
- Spec: [Subagent definitions](subagent-definitions.md)
- Spec: [Workflow gates](workflow-gates.md#observed-runs)
- Spec: [Run markers](run-markers.md)
