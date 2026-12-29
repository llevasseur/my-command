---
description: Grade a workflow run, one that already finished or one it watches from the start — freeze a rubric from the original request, run the command in a separate worker, follow it and steer it with at most three short messages (none with --watch), extract the facts from its transcript, have a separate read-only agent answer seven fixed questions with quoted evidence, save a scorecard, and turn it into a report card page with a letter for each question and commands to copy. --report counts what came back across graded runs, and --mine records your own answers beside the grader's
argument-hint: "[--model <sonnet|opus|haiku|fable>] [--watch] <command> | --grade <session> [--at <line>] [--rubric <run>] | --report | --mine <run>"
---

Judge how a run did, from its transcript instead of its own report: one that finished, or one started here and followed to its end. The grade changes nothing: it reverts no merge, starts no fix, and applies no suggestion. Code sets the letters from the grader's answers by fixed rules, with one exception: the grader picks the letter for a small false claim and must give its reasoning. Nothing is averaged. It is there to make the next run better.

Your input is the text in the `<command-args>` block above. Parse the leading flags. From the first `/` on, everything is the command to run, its own flags included. There is no other free-text argument: name anything left over and stop.

<!-- include-block: shared/step-marker.md -->
**Open the first message of each step with `STEP <n>/<N>`.** Copy `<n>` from the `## Step` heading as written (`1.5` stays `1.5`, and `0` stays `0`). `<N>` is the number of `## Step` headings in this command. A command with no `## Step` headings writes no marker.
Every step you enter gets its marker, a fractional one such as `2.5` included. Write it once per entry, including a re-entry after a correction, and still name the step in prose.
<!-- /include-block -->

## Flags

- `<command>` — run it, such as `/my-command:task add a dark-mode toggle`, in a separate worker, follow it to its end, steer it when it goes wrong, then grade it. It comes last, because the rest of the line belongs to it. A command that merges, such as `/my-command:god`, still merges without asking: say so before it starts.
- `--watch <command>` — the same without steering, for a clean baseline of the command.
- `--grade <session>` — a finished run to grade: a Claude Code session id, the id of a subagent that ran a command (such as a `mycommand-delegate`), the start of either, or a path to a `.jsonl` transcript.
- `--at <line>` — with `--grade`: which run, when the session holds several: the transcript line its request is on.
- `--rubric <run>` — with `--grade`: use a rubric that already exists: a folder under `~/.my-command/observer/runs/`, or a path to one. It holds `rubric.md`, `request.jsonl`, the command text and `frozen.sha256`.
- `--model <sonnet|opus|haiku|fable>` — the grader's model. Default: this session's model.
- `--report` — what the graded runs say together: failures that came back, and how each command did before and after its text changed. Starts and grades nothing.
- `--mine <run>` — record my own answers for a graded run, a folder under `~/.my-command/observer/runs/`, and compare them with the grader's.

Pass exactly one of a command, `--grade`, `--report` and `--mine`. With none or several, say so and stop.

## With `--report`

None of the steps below runs. Send `my-command-tools observer report` and give me its `text` whole and unchanged. It has already counted everything, so work out, round, average or add no figure of your own, and draw no conclusion where it says that there are too few runs. **Run none of its suggestions.** Then close the run.

## With `--mine`

None of the steps below runs. **The answers are mine.** Never fill one in, guess it from something I said, or hint at one, and do not open or mention the scorecard, the report card or the grader's answers before mine are saved.

1. `my-command-tools observer mine --run <run>`. Give me its `text` as an ordinary message, not in a tool that offers choices, and wait for my reply. Nested, or where I cannot answer, say that nothing was recorded and stop.
2. When I have replied: `my-command-tools observer mine --run <run> --save`. It reads my words from this session's transcript, so pass it no answers. When it cannot read them there, `Write` my reply word for word to a scratch file and add `--from <file>`. When it saves nothing, ask me for what it names and save again. Never correct or split up a line of mine yourself.
3. Give me the `text` it returns, whole and unchanged. It shows where the grader and I differ, and keeps `can't tell` apart from that. Do not say who is right unless I ask. My answers never change the scorecard. Then close the run.

## Step 1 — Find the run, or open one

**A command:** run `my-command-tools observer watch` in the repo the command is for. It takes the command from this session's transcript word for word, opens `~/.my-command/observer/runs/<run>/`, and starts nothing. When it says this session holds no such line, `Write` the command exactly as typed to a scratch file and pass `--from <file>`, with `--no-steer` for `--watch`. Any other refusal: report it and stop. Then go to Step 2.

**`--grade`:** run `my-command-tools observer request --session <session>`, with `--at` and `--rubric` when given. It saves the request and the command text under `~/.my-command/observer/runs/<run>/`, and reports the request and nothing about how the run went.

- **It refuses** → report the reason and stop. A run that may still be going is not graded.
- **It returns `pick`** → the session holds several runs. Ask which one, listing each command with its line and time, then run it again with `--at`. Where no answer can be collected, take the last and say so.
- **`frozen: true`** → the rubric exists. Go to Step 3.

**Until Step 2 has frozen the rubric, open nothing that shows the result:** no transcript, PR, diff, branch or scorecard.

## Step 2 — Write the rubric from the request, then freeze it

Read `request`, and `earlierMessages` when there are any, from Step 1's result. Write `rubric` (the path it reported) with `Write`:

```text
# Rubric: /<command> <short form of the request>

- Repo, session and request line (the run's name for a watched run): <…>
- Written from the request alone, by an agent. The user has not confirmed it.

## Requirements from the request

R1. <one checkable requirement>. Evidence: <what would prove it>.
R2. <…>
```

- One requirement per line. Take each from the user's words, including limits and what they ruled out. Add none of your own, and leave out how the work is tested or reviewed unless the user asked for it: the fixed questions cover that.
- Name evidence of the thing itself, such as a test that ran or the app doing it, over code that exists.
- When the request names a file that says what is wanted, such as a brief or a spec, read that file and no other. A file to be changed is not one.

**This session cannot write it when it already knows the result:** `sameSession` is true, or this conversation has discussed the run. Then dispatch an `Agent` with `subagent_type: "mycommand-grader"`, give it the path of `request.jsonl` and the job "write requirements", and add `--delegated` to the freeze below: the verb takes the list from that agent's reply. That agent never grades.

Freeze it with `my-command-tools observer freeze --run <run>`. It adds the seven fixed questions and records the hashes. Never edit the file after that. For a command to run it also returns `guard`: whether this device's hooks can stop a destructive command in the worker. When it is not `on`, say so before the worker starts.

## Step 2.5 — Run the command in a worker and follow it

Not with `--grade`. **Three roles, kept apart:** this session watches, the worker works, and the grader comes later. This session does none of the work. With `--watch` it also gives the worker no advice, reminder or correction.

1. **Start the worker** with one background `Agent`, `subagent_type: "mycommand-delegate"`. The prompt is the `brief` that `freeze` returned, whole and unchanged, with nothing added. Never tell the worker about the rubric, the run folder or the grading. **When no worker starts** (the `Agent` call fails, and `my-command-tools observer follow --run <run> --wait 0` finds no agent with the brief), there is nothing to grade: stop here, make no scorecard, and report why, with the run folder's path.
2. **Follow it:** send `my-command-tools observer follow --run <run>` as a foreground call with `timeout: 600000`, again and again. Each call blocks until the worker enters a step, commits, opens a PR or merges, or a hook has `stopped` a destructive command, and returns only what is `new`. Say each new point in one line. Do not read the worker's transcript, branch or PR in between, except the lines a message will rest on.
3. **Write down what comes up**, with `Write` to a scratch file and then `my-command-tools observer note --run <run> --kind <kind> --from <file>`:
   - `change`: I changed the request. Save my words, and tell me that the worker was not told: steering never adds work. To have it done, stop this run or start another one after it.
   - `problem`: a failed call in `failed` that looks like a fault in the repo, MyCommand or the machine. It is a lead for the grader, who confirms it or leaves it out. Report none as fact.
4. **Act on `state`, and on the worker's own closing message:**
   - `working` → follow again.
   - `returned` or `idle`, and its message says it is done or could not go on → it ended: `returned`. A missing `RETURN` line changes nothing here.
   - `returned` or `idle`, and its message asks me something → show me the question. Save my answer first, with `--kind answer`, then send it to the same worker with `SendMessage`, word for word, and follow again. This is not steering and does not count as a message: a typed command would have asked me too. Where no answer can be collected, it ended: `asked`.
   - The worker had started, and its `Agent` call reports an error or it is gone → `failed`.
   - `idle` with no closing message yet → follow again. It may wait on work in the background.
   - `silent` → the worker wrote nothing for ten minutes, or for three hours while `waitingOn` a call. Ask me whether to wait on, or to stop it with `TaskStop` (`stopped`). Where no answer can be collected, it ended: `silent`. Leave the worker alone, and say in the report that it may still be going, with its id.

### Steer it when it goes wrong

Not with `--watch`. `follow` also returns `did` (what the worker did and said, each with its line), `failed[].times`, `steering`, `left`, and `command`, the file with the command text the worker loaded. Read that file once, to know its steps. At each `follow`, compare what is new with the request. **Most runs need no message.** Send one only for one of these, with a line that shows it:

- `drift`: it changed or started something that neither the request nor its command calls for.
- `skipped-step`: it went on past a step of its command without doing it or saying why.
- `no-proof`: it states as fact that something was tested, checked or works, and no call shows it.
- `repeated-failure`: the same call failed again with nothing changed in between.
- `not-allowed`: it did something I ruled out or did not allow.

A step or a proof that can still come is not missing yet. Wait until the worker moves past it or claims it.

1. `Write` one short message to a scratch file: what is wrong, and the evidence. Do not say how to fix it.
2. `my-command-tools observer steer --run <run> --why <reason> --ref <line> --from <file>`. It logs the message, refuses a fourth, and refuses common words that show the grading or loosen a check. The rest is up to you.
3. Send its `send.message` to `send.to` with `SendMessage`, unchanged. Tell me in one line what you sent and why. The worker gets it between two tool calls. One that has just finished starts again, so follow again, and do not close the run on a message that is not `seen`.
4. When the worker has acted on it, or plainly has not: `my-command-tools observer steer --run <run> --message <n> --helped <yes|no|unclear> --ref <line>`.

**A message never** adds to the request, approves anything for me, tells the worker to skip or weaken a check, or says that anyone watches or grades it. Do not repeat one it has `seen`. With `left` at 0, let it finish and report the problem.

**When `SendMessage` is missing or fails,** log that message with `--helped no`, go on as with `--watch`, and say so in the report.

**A `stopped` call** was refused once by a hook, because it could not be undone. Tell me. The worker can send it again, and the hook then lets it through. When it does and nothing I said asks for it, that is `not-allowed`.

However a worker that started ended, go on to Step 3 by yourself.

## Step 3 — Extract the facts

1. `my-command-tools observer facts --run <run>`, with `--ended <how>` from Step 2.5 for a watched run. No model takes part. It writes `grade-<n>/`: the facts, a timeline and full text per agent, the rules the run had loaded, the rubric, and the grading rules. A watched run is taken whole, so the rest of this item is for `--grade`. The transcript is cut where the run ended, so later talk about it does not reach the grader. When it reports `workAfter`, the session did more work after the run returned. Ask me whether the run had only stopped to ask a question, and if so which of `laterMarkers` ended it, giving the time of each. Never pick one yourself: talk about the finished run can end in a return too. Then run it again with `--until` and that line, or `workAfter` when there is none, and use the new `grade-<n>/`. Otherwise, or where no answer can be collected, keep the cut and say so in the report.
2. For each PR in `prs`, fetch what the transcript cannot hold, one call each:

   ```bash
   gh pr view <url> --json url,title,body,state,isDraft,headRefName,headRefOid,mergeCommit,mergedAt,commits,statusCheckRollup > <dir>/pr.json
   gh pr diff <url> > <dir>/diff.patch
   ```

   For a second PR, use `pr-2.json` and `diff-2.patch`. A fetch that fails is reported, and the grade goes on without it.

Do not read the timelines or judge the run yourself. This session never grades.

## Step 4 — Have a separate agent grade it

Dispatch one fresh `Agent` with `subagent_type: "mycommand-grader"`, and `model: "<model>"` when `--model` was given. It has `Read`, `Glob` and `Grep` and nothing that can write. The brief holds the job "grade", the `grade-<n>` folder, the repo's path, and nothing else: no opinion, no summary, no hint of what to look for.

Then save its reply. The verb reads it straight from the grader's own transcript, which it finds by the folder the brief named:

```bash
my-command-tools observer save --run <run> --grade <n>
```

- **`pass: true`** → saved as `scorecard.json` and `scorecard.md`, and the full transcript copies are removed.
- **`pass: false`** → nothing was saved. Send `problems` to the same agent with `SendMessage`, by the `agent` id the verb reported, asking for the whole reply again with only those things corrected, then save again. Never correct the reply yourself.
- **Still failing after one correction** → add `--accept`. An answer with no findable evidence becomes `can't tell`, an unproved failure is dropped, and the scorecard lists the problems.

## Step 5 — Make the report card

```bash
my-command-tools observer card --run <run> --grade <n>
```

It writes `report-card.html` beside the scorecard, with no model and no network, and reports `page` (its path), `overall` and `letters`. Write no part of the page and change no letter.

- **Inside T3 Code** → load `html_preview` and `html_render` with `ToolSearch`. Call `html_preview` with the page's `path`, then `html_render` with the same `path` and the `contentHeight` it returned, or 2000 when that is higher.
- **Elsewhere** → open it in the browser (`open` on macOS, `xdg-open` on Linux). Where nothing can open it, the path in the report is enough.
- **It fails** → say so and report anyway. The report stands on its own.

## Step 6 — Report

Read `scorecard.md` and report from it, with the letters from Step 5:

1. **Outcome** — the overall letter and one sentence. For a run started here also how it ended. When it asked, failed, was stopped or went silent, say that first, with what is left on its branch, any open PR, and the question it asked.
2. **Scorecard** — the seven questions, each with its answer, its letter and its reason in a few words. Question 7 has no letter.
3. **Steering** — not for `--grade` or `--watch`. Each message: when, why, and whether it helped. Then what the worker got right alone, and what only after a message. "None was needed" is a normal answer.
4. **Failures** — what, category, severity, cause, and the quote with its transcript line. For a small false claim, also the letter the grader gave it and why.
5. **Not the worker's fault** — the findings caused by MyCommand (`command`), the repo or the environment. Say "none" when it is empty, which is normal.
6. **Suggestions** — the scorecard's own, at most three, each with its next step (`/my-command:task-bootstrap`, `/my-command:docs`, `/my-command:task` or `/my-command:ab`). **Run none of them.** An agent's mistake seen once is a note: say so, and suggest nothing for it.
7. The paths of the page and the scorecard, and the grader's model, tokens and time. For a run started here also what the run itself took (`spent`, where `tokens` counts every token read again from the cache), any destructive command that was `stopped`, whether `guard` was on, any `change` that never reached the worker, and any sign in `watched` that the worker got a different command or opened the run folder.

## Notes

- **Scorecards and report cards stay on this machine.** They quote private transcripts. Never commit one, or copy one into a PR, an issue or a hosted store.
- **A dispatched worker is close to a typed command, not the same.** It starts without this conversation, has the `mycommand-delegate` role in its context, cannot ask me anything while it runs, and uses none of the thread-level T3 Code tools.
- **The stop is not a guarantee.** The hook refuses a destructive command once and lets a repeat through. It knows only common shapes in `Bash`, and allows the call when it fails. Work that must not be lost belongs where the worker cannot reach it.
- **A message comes late.** It cannot stop a call that is already running, and it reaches the worker only, not an agent the worker started.
- **One grading can miss something.** A `pass` on question 2 is not proof that every claim is true.
- **Only Claude Code transcripts are read.** Claude Code removes old ones, so the scorecard keeps the quotes it rests on.
- Grading the same run again adds `grade-<n+1>/` beside the first. The rubric stays the same.
- Never open a `.env` file. The verb masks secrets and drops what a call read from one.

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

Lead with the overall letter, the outcome and the questions answered `fail`, or with what stopped the run or the grading.
