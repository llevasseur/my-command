---
description: Close the loop on a branch — boot the repo's app, have an agent exercise the change in it, repair what it reports, and re-check until the verdict is green or the rounds run out
argument-hint: "[--rounds <n>] [--no-verify] [--smoke] [what the change was supposed to do]"
---

Verify a branch **against the running app**, not against the diff. Boot it, exercise it, repair
what comes back, re-check. The verdict is advisory: it never blocks a merge.

The text in the `<command-args>` block above: parse leading flags off the front. Anything else
is the **intent** — what the change was supposed to do. Absent, this run infers it.

<!-- include: shared/closing-turn-anchor.md -->**Before the first tool call, anchor the way this run ends.** Put "close the run in a text-only turn" in the harness todo/task list as its own final item — worded on its own, never folded into the work it follows. The todo list is live session state that a compaction carries forward; this prompt is not, so once this run is summarized that item is the only surviving record that an outcome is still owed. **A run another command invoked inline with the `Skill` tool anchors its handback instead**, worded as "hand back to the invoking command in its next turn": a nested run that spends a text-only turn ends the whole assistant turn and strands every step its parent still owes, so the item it carries must not tell it to. A run the user invoked directly, and one dispatched as a subagent, both anchor the text-only close. **Resolve the item in the same tool-call turn as the run's last piece of real work** — the teardown, the final `verify`, the closing `gh` call — so the anchor is already marked completed when that turn returns and the only thing left for the run to do is speak. **Never leave marking it as a call of its own after the work ends.** A run whose last scheduled action is a bookkeeping tool call ends on that call: the mark lands, the message that was meant to follow it does not, and the run records no outcome — the exact failure this anchor exists to prevent, arriving through the anchor itself. Compose the closing message against a task list that is already clean, and if the anchor somehow survives the work, close it alongside whatever you are already calling rather than scheduling a turn for it — a still-open anchor is never a reason to end the run on a tool call.<!-- /include -->

<!-- include-block: shared/step-marker.md -->
### Mark each step as you enter it

**Open every step with its marker, on the first line of the message that enters it:** the word `STEP` in capitals, the number written in the `## Step …` heading you are entering, a slash, and how many `## Step …` headings this command declares — `STEP <n>/<N>`. The marker states the step outright, so the record of this run anchors it exactly instead of inferring it from the words around it.

- **Take `<n>` from the heading, not from a count of the steps you have finished.** `## Step 1.5 — …` writes `1.5` and keeps the fraction. A command whose headings start at `## Step 0 — …` writes `0` for its first step. `<N>` is the number of `## Step …` headings in this command, counting a `Step 0` and a `Step 1.5` like any other.
- **A command with no `## Step …` headings has no marker to write.** A single `## Steps` list declares nothing to anchor against, so open those runs in prose alone.
- **Write the marker on entry, once.** Continuing inside a step you already opened writes nothing. Re-entering a step after a correction writes it again, because that is an entry.
- **Keep naming the step in prose as well.** The prose is the only reading for any message the marker is missing from (ADR 0024). Dropping it to save a line costs the fallback and buys nothing.
<!-- /include-block -->

## Flags

- `--rounds <n>` — round ceiling. Default `12`. **Must exceed 10**; a smaller value is refused,
  not clamped. Repair converges late or not at all, and a ceiling that ends the loop before it
  can converge reports `red` for a fix that was two rounds away.
- `--no-verify` — do nothing. Report `skipped` and stop. Uniform wherever it is passed.
- `--smoke` — also exercise the repo's own smoke scenarios, not just the diff. Off by default.

## Step 1 — Resolve the branch and the intent

<!-- include-block: shared/batched-discovery.md -->
### Discovery runs as one batched pass

This is a step of the workflow, not a habit to recall. Run it whenever a phase of this command has to look at more than one file.

1. **Enumerate every path, pattern, and probe, then send them as parallel calls in one turn.** Read each file once, and pass every path to a single `git diff <base>...HEAD -- <path> <path> …`. `PreToolUse` gates refuse the serial, re-read, and per-item shapes and explain why when they do.
2. **Re-establish the read-before-write precondition after a compaction.** `Edit` and `Write` reject a file this *session* has not read. Inherited context, a continuation summary, and shell output do not satisfy that precondition, even though the summary reads as though they do. So after any compaction boundary, session continuation, or hand-off into this command, treat the precondition as unmet: enumerate the files the next edit pass will write, `Read` them in one batch (a targeted `offset`/`limit` slice counts), and edit only once that batch returns. Re-running the rejected `Edit` cannot clear the error — the batched `Read` is the fix, and doing it for the whole pass at once is what stops the same rejection repeating file after file.
<!-- /include-block -->

1. `my-command-tools state` — the branch, the base, whether there is work.
2. `my-command-tools scope` — the changed files.
3. No intent in the arguments → infer it, in one batched pass: the branch diff, the branch name,
   and `my-command-tools prs view <number>` for the PR body if one is open.
4. **Inferred intent is stated as inferred** in the report, with what it was inferred from. A
   verdict is only as good as the criteria behind it, and an inferred criterion is weaker.
5. `hasWork: false` → `skipped`. Go to Step 6.

## Step 2 — Read the run contract

`bash scripts/bootstrap-worktree.sh --print-verify-contract` → `{boot, health, login, routes}`,
plus an optional `stop` and an optional `api`:
`{"suite": "<shell command run from repo root>", "report": "<repo-relative dir holding the
suite's HTML report index.html>", "journal": ["<URL returning the outbound-call journal as
JSON>", ...]}`. Only `api.suite` is required inside `api`. When it is there the verifier runs
that suite on the `http` tier instead of ad hoc `curl`.

- No script, no flag, or unparsable output → **detect**: a `dev`, `start`, or `preview` script in
  `package.json`, and the real bound port read out of the startup log.
- <!-- include: shared/static-html-serve.md -->**A changed `.html` page is served, not skipped.** People open those pages in a browser, so a changed `.html` file that no `routes` glob matches is still served. Collect every such file the diff adds or modifies and run `my-command-tools app start --static <file> --static <file> …`. It serves the deepest directory that holds all of them, read-only, on an ephemeral `127.0.0.1` port, and prints one URL per page under `pages`. It needs no run contract and no repo config, and it runs beside a booted app rather than replacing it. Hand the verifier those URLs as routes beside any the contract mapped. A diff whose only served change is such pages boots nothing else, and `my-command-tools app stop` stops the static server along with the app.<!-- /include -->
- Nothing to boot and no changed `.html` page → `skipped`. Go to Step 6.
- No changed file matches a `routes` glob, no changed `.html` page, and nothing else in the diff
  is served → `skipped`. Go to Step 6.

Record which of the two paths ran. It goes in the report.

## Step 3 — Boot the app

`my-command-tools app start`. It picks an ephemeral port, waits on the health probe, and records
the pid. Boot it when a changed file matches a `routes` glob or the diff otherwise reaches what
the app serves; a diff of static pages alone skips this boot. Serve each changed `.html` page
outside `routes` with `my-command-tools app start --static`, as Step 2 says, whether or not the
app booted.

- `healthy: false` → do not spawn the verifier. Read the `log` it names, repair, `app start`
  again. This counts as a round.
- Never boot by hand and never background a dev server yourself. The recorded pid is what
  Step 6 stops.

## Step 4 — Spawn the verifier, once

Read `my-command-tools doctor` first, for the one fact the spawn needs: `playwright.installed`,
and the `source` that answered.

**When it is true, sweep before any browser starts: `my-command-tools browser sweep`.** It closes
`playwright-cli` daemons older than an hour whose session name matches the scheme below, and
reports the rest under `kept` with the reason it left them. This runs first because teardown
cannot be left to the previous round: the leak happens precisely when a round dies before its
own close, so the sweep is the half that needs no cooperation from a run that is already gone.
It never touches a session this scheme did not name, and `playwright-cli close-all` is never
used — that would take a browser a human is driving.

**Inside T3 Code, the browser is T3's.** When this session can call `mcp__t3-code__*` tools, tell
the verifier its browser tier is `t3-preview`: it drives T3's own browser with the `preview_*`
tools, records each round as an MP4, and copies its screenshots into the `shotsDir`. Everything
else here is unchanged — the contract, `app start`, one verifier spawned once, repair in this
run, and `shots record` — so `/my-command:pr` publishes those screenshots exactly as it publishes
`playwright` ones. Hand it the `playwright-cli` command and a session name as well when `doctor`
reports one, as its fallback if the preview tools do not load. The sweep below still runs, since
it only touches `playwright-cli` sessions.

Then `my-command-tools browser session --round 1` for the name this round opens under. `Agent`
with `subagent_type: "mycommand-verifier"`. Hand it, and nothing else:

- the intent, stated as given or inferred,
- the changed-file list,
- the run contract, or the detected boot and port,
- **the `pages` URLs `app start --static` printed**, when Step 3 served any, stated as routes to
  open in the browser like any the contract mapped,
- **the `playwright-cli` command, when `doctor` reports `playwright.installed`** — that is what
  makes the browser tier reachable in a repo with no Playwright of its own, and what the `http`
  tier photographs its evidence pages with,
- **the session name and the close command `browser session` printed**, and that the round
  closes that session by name before it replies, on every exit path. The name carries the branch
  and the round, so a sweep can recognise it after the run that opened it is gone,
- **the `shotsDir`** — this run's own directory in the keep,
  `~/.my-command/shots/<repo>/<branch>/run-N/`, the absolute path `worktree begin` reported.
  A run with none in hand, such as one on the current checkout, asks `my-command-tools shots dir`
  for it before anything is captured,
- **the baseline, when `my-command-tools shots read` reports one.** That field is the newest
  earlier run on this branch that photographed something, and it is how a round on a branch
  somebody already verified says what *changed* rather than describing a fresh capture alone.
  Hand it over as one line per shot, `<absolute path> | <label> | <sentence>`, and say it is
  the newest prior run rather than the branch's whole history. `baseline: null` means nobody
  has verified this branch before: pass nothing and say nothing.
  <!-- include: shared/baseline-comparison-only.md -->**Say the baseline is for comparison only.** The verifier describes what changed in its `saw:` sentences, and never copies a baseline image into this run's `shotsDir` or passes one to `shots record`: that image was published with its own run, and a copy is posted a second time. A before/after pair is captured in this run, the before on the base branch, or it is omitted.<!-- /include -->
- the round ceiling.

**Spawn it once.** Every later round is a `SendMessage` to the same agent, so the boot, the
driver, and its repo context are paid for once.

It replies with a verdict — `green`, `red`, `unverified`, `skipped` — a tier, an `exercised`
line, a path to its evidence, and the screenshots it saved, plus the recording on `t3-preview`. **On `playwright` and `t3-preview` it also reads each
of those screenshots back, one `saw:` line per shot above the verdict, in three parts split by
` | `: the filename, a label naming what the shot is, and one sentence on what it proves.** A
`green` on a browser tier is not reachable without it, and a screenshot contradicting the intent
makes the verdict `red` however the DOM assertions read. A reply with shots, a browser
tier, and no `saw:` lines has not looked at its own evidence — message it back for them rather
than accepting the verdict; so has one whose `saw:` lines carry a filename and nothing else. It
also lists what the round could not prove, one `gap:` line each. **The `http` tier reads its
screenshots back the same way**, and the same rule sends a reply with `http` shots and no `saw:`
lines back for them. <!-- include: shared/http-tier-evidence.md -->**The `http` tier photographs its exchanges, not the app.** It writes every HTTP exchange it ran (method, URL, status, key headers, body, and each assertion with pass or fail) into an evidence HTML page in the `shotsDir`, screenshots that page with the device's `playwright-cli`, and reads each image back as a `saw:` line plus `gap:` lines, exactly as `playwright` does. When the run contract declares an `api` object, it runs the repo's own `api.suite` instead of ad hoc `curl` and screenshots the `api.report` HTML and each `api.journal` URL. With no `playwright-cli` it records a `gap:` and saves no image, and it never installs one. `/my-command:pr` publishes an `http` run's screenshots only when they carry `saw:` lines, captioned as rendered from recorded HTTP exchanges and not loaded in a browser (ADR 0035).<!-- /include --> `static`
and rounds that saved no screenshots carry neither. **Read the evidence path only when you need
it.** Do not ask for logs in the reply.

## Step 5 — Repair, then re-check

Repair happens **here**, in this run's own context, which holds the intent. The verifier never
edits code.

Each round:

1. `green` → stop. Go to Step 6.
2. `unverified` or `skipped` → stop. Neither improves by repeating.
3. `red` → fix the code, commit it on this branch, then `SendMessage` the **same live verifier**
   to re-check against the same booted server. Read `my-command-tools browser session --round
   <n>` for that round's own name and send it along: one session per round, each closed by the
   round that opened it.
4. Restart the app first only when the fix changed something the running server cannot pick up.

Stop at the ceiling. Record the round count.

**`green` is the criteria being demonstrably true in the running app.** Not "it booted", not
"the build passes", not "no errors in the log". A verifier that cannot name the route, the
interaction, and the observed result reports `unverified` instead.

## Step 6 — Stop the app, record the verdict, and report

**`my-command-tools app stop`, always.** Green, red, skipped, refused, or stopped early — a
booted server outlives this run otherwise, and `worktree reap` misses one whose argv does not
carry the worktree path.

**Then record what this loop did, in the same turn:**

```
my-command-tools shots record --tier <tier> --verdict <verdict> --rounds <n> \
  --shot "<file> | <label> | <sentence>" --shot "..." --gap "<what was not proven>" \
  --failure "<gate> | <what it said>" --failure "..."
```

Add `--dir <path>` when the screenshots were saved anywhere but the `shotsDir`: the verb copies
that directory's images into the run before it records, and without it they count as nothing.

That writes `verdict.json` beside the screenshots, and it is the **only** thing that makes them
publishable: `/my-command:pr` publishes a branch's screenshots when this record says a **browser** tier
took them, or says `http` and carries at least one `--shot` read-back, and publishes nothing at
all when no record exists. Record every ending, not just a green
one — a `red` loop's screenshots are the ones a reviewer most needs, and the verdict never
withholds them. A run that took no screenshots still records, because the record costs nothing
and its absence is what `/my-command:pr` reports as a warning.

**One `--shot` per screenshot, carrying the verifier's last `saw:` payload for that file
verbatim, and one `--gap` per `gap:` line.** `/my-command:pr` publishes those words under each image and
never writes its own: a shot recorded without one is published as unlabelled, and the verb names
it under `undescribed` so you can go back for the line. The last `--shot` for a file wins.

**One `--failure` per failure this loop hit, whether it was fixed along the way or was still
standing at the end.** `<gate> | <what it said>` — the gate, check or assertion that failed, and
its message in one line. The verb derives an id from those two parts and records the failure
with **no provenance**, which is the point: the round knows a gate went red, and whether this
branch caused it is settled later. Report each id, because that is what a later `resolve` names.

**Never guess a provenance, and never leave one to a classifier.** When the answer becomes known
— the fix cleared it, so it was a regression; the default branch was already red, so it was
pre-existing — write it with `my-command-tools shots resolve --failure <id> --provenance
regression|pre-existing --note "<why>"`. `shots read` lists the ids still waiting under
`unresolved`. ADR 0017 carries the reasoning, and ADR 0007 is why this is a verb rather than a
question: with both log tails in hand the comparison is a function, not a judgement.

**The tier is what decides it, so name the tier you actually ran.** Writing `playwright` for an
`http` round puts unexercised images in front of a reviewer as though a browser had loaded them,
which is the one failure this record exists to prevent. An `http` round records `http`, and its
caption on the PR says the images were rendered from recorded HTTP exchanges. The verb refuses a tier or verdict
outside the four-tier, four-verdict vocabulary rather than recording a typo.

The report:

- verdict, tier, and round count,
- the `exercised` line for a `green`, or what stood in the way for anything else,
- the intent, and whether it was given or inferred,
- contract or detection,
- the evidence path, and on `t3-preview` each round's recording by path,
- **each failure recorded, by id**, with its gate and its one-line message, and that its
  provenance is unset. An id nobody is told is an id nobody can resolve,

- **the saved screenshots, each by path.** They outlive this run — they were written straight
  into `~/.my-command/shots/<repo>/<branch>/run-N/`, so no teardown has to cooperate **to keep
  the images**, and `/my-command:pr`
  embeds them in the PR when the recorded tier is a browser, or `http` with read-backs — so the
  report is where someone
  learns they exist. They do not outlive it by
  much: the keep is pruned to seven days, aged run by run from its newest file. A screenshot nobody
  was told the path of is evidence nobody reads. Carry the verifier's `saw:` label and sentence for each
  one into the report beside its path: they are what make the image a looked-at observation
  rather than a file.

**The verdict is advisory and this run changes nothing about the branch's fate.** It opens no
PR, blocks no merge, and fails no build. A `red` here is information for whoever reads it.

## Step 7 — Close the run in a text-only turn

<!-- include-block: shared/closing-turn.md -->
**Every run states its outcome on the way out, and *how* it states it depends on how this run was invoked.** One mechanic decides all three cases: in Claude Code an assistant message carrying text and **zero tool calls** ends the assistant's turn and hands control back to the user. That is what records a run's outcome — and it is also what strands a parent pipeline when a nested run spends one, because the parent's remaining steps never get a turn to run in.

**Tell which of the three cases this run is in before composing anything, from how it was invoked:**

- **Outermost** — the user invoked this command directly, as the prompt this turn is answering. No other command run encloses it. It **closes in a text-only turn**.
- **Nested inline** — another command invoked this one with the `Skill` tool in this same session, as a step of its own pipeline, and that parent still has steps owed once this one returns. It **hands back without spending a text-only turn**.
- **Subagent** — this run was dispatched with the `Agent` tool (`--sub`, a delegated unit, any Agent-tool dispatch). It has its own conversation, and its final message is a report *to* the parent session rather than a turn *in* the parent's conversation, so nothing of the parent's is waiting behind it. It **closes in a text-only turn**, exactly like an outermost run.

**Outermost and subagent: close in a text-only turn. Never skipped, never delegated.** The run is over when this session sends **one message carrying text and zero tool calls** — not when the work lands. That is the mechanic, not a style preference: a run's outcome is recorded only from a message with no tool call in it, so a message carrying the report *and* a tool call is recorded as a decision mid-run, and a run whose last message is a tool call records no outcome at all. Make the last tool call, let it return, then reply with text alone.

**Nested inline: hand back without spending a text-only turn.** Emit the report and the return marker as **text in the same assistant message that carries the parent's next tool call**, so the turn continues into the parent's next step instead of ending and returning control to the user. A nested run that closes in a text-only turn strands every step its parent still owes, including the next child, the teardown, and the parent's own outcome, so a live run reads as abandoned (ADR 0022). So do not compose a message of text alone here, and do not stop to let the parent speak: say what this run did, write the marker, and make the parent's next call in that same message. The parent's own closing turn is the one that records the outcome for both.

- **Every exit routes here, not just the shipped one.** Finished; nothing to do; a gate still failing; a step blocked, refused, or awaiting my answer; the request abandoned as wrong. The wording changes; which of the three cases applies does not. A run that stopped early says where it stopped and what is on the branch, and leaves `/my-command:revive <thread id>` as the recovery path when the proxy thread id is available. A nested run that stopped early still hands back in the parent's turn — it reports the stop as text beside the parent's next call, and the parent decides whether to carry on.
- **Say it in one self-contained line first**, then any detail. Someone who never saw the request should be able to read that line alone.
- **End the message with this run's return marker, alone on the last line, in all three cases:** the word `RETURN` in capitals, a space, then the name this run was invoked under, leading slash and all — `RETURN /<command>`, carrying whatever namespace prefix that invocation carried. Written **exactly once**, on the last line of the message that hands control back, whether that message is a text-only close or a nested handback riding the parent's next tool call. The marker is the only record of where a run handed control back, so it is never weakened, deferred to a later message, or dropped because the turn continues: without it a nested run's span runs on to the next nested invocation, or to the end of the transcript for the last one, and that run is charged with everything its host did after it returned. **A run that ends abnormally never reaches this step and writes no marker**, so its span still runs to the end of the transcript: the marker makes the normal exit exact and leaves the abnormal one exactly as it already was.
- **A compaction boundary is a checkpoint, not an ending.** A recap prompt ("The user stepped away and is coming back…"), a `[SYSTEM NOTIFICATION - NOT USER INPUT]` event, or a session-continuation preamble each mean the run is still owed its turn: answer that prompt in text alone, say where the run actually stands, and restore the anchor todo item if it did not survive. A session is likeliest to die just after a compaction, so that answer is often the only outcome the run ever records. **Each side of the boundary records its own standing**, because a run split across two transcripts is two runs to the record: one that carried a PR across a boundary and closed on neither side reads as two abandoned runs, not one shipped one.
- **Every prompt from me opens a task, and only a text-only reply closes it.** The transcript starts a new `## Task:` at each of my messages — a mid-run question, a correction, a recap prompt, a change of direction — and writes `- done:` only when a reply carries text and no tool call. So answer my message in text alone *before* returning to tool calls. That is true even inside a nested run: my message is addressed to the session, not to whichever command currently holds it. A run that reads the message and keeps working straight through leaves that task, and every task before it, with no outcome line. There is no `- done:` marker to type: that line is written for you from any text-only turn, and skipped entirely from a turn that carries a tool call.
- **A reply to another session is not this turn either.** `SendMessage` is a tool call, so a run whose whole job was answering another agent records no outcome when that reply is the last thing it sends. Send the reply, let it return, then close in text alone — even when the closing message says much what the reply already said.
- **A subagent's report is never the dispatching run's turn.** The outcome belongs to the session the run started in, so after an `Agent` call returns, close that run in a message of your own.
- **Resolve the anchor before the message is composed, never as a call after it.** Mark the anchor todo item completed in the same tool-call turn as the run's last piece of real work, so nothing is left scheduled when that turn returns and the run's next action is the message itself. A standalone final mark lands and the message never follows, so the run records no outcome (ADR 0022). Handing back with it still open reads as abandoned, so close it — alongside a call you were already making, never as a turn of its own.
- **Do not tack the report onto the tool call before it — in the two closing cases.** `ExitWorktree`, `worktree end`, `verify`, and a closing `gh` call are exactly the calls that sit at the end of an outermost or subagent run and swallow the outcome. The nested handback is the deliberate exception and the only one: there the report rides the parent's **next** call, which is what keeps the parent's turn alive.
<!-- /include-block -->

Lead with the verdict, the round count, and the tier.

## Notes

- **Never install a browser.** No `npx playwright install`, no browser download, no package add
  — the same rule whether the browser would have come from the repo or the device. A device with
  no `playwright-cli` and a repo with no Playwright of its own means the tier is unavailable, and
  the verifier drops to HTTP probes, records a `gap:` that the exchanges were not photographed,
  and saves no image. The installer prints the global
  install command for a human; nothing here runs it.
- **The browser is closed by the round that opened it, and swept by the next one.** Every
  `playwright-cli -s=<name>` starts a persistent `cliDaemon.js` owning a Chrome tree of about
  ten processes, which reparents to PID 1 and outlives whatever spawned it. The verifier closes
  its own session by name on every exit path; `my-command-tools browser sweep` catches the ones
  a round died before closing. `close-all` is never used, at either end.
- **The seeded login is for a localhost URL this run booted, and nothing else.** Any other host
  means the credentials are withheld and the round reports `unverified`.
- Persisted Playwright specs are out of scope: the specs and logs the verifier writes are
  scratch under `$CLAUDE_JOB_DIR/tmp` and ship with nothing. **Screenshots are the exception** —
  they go to the `shotsDir`, which is this run's directory in
  `~/.my-command/shots/<repo>/<branch>/` rather than anywhere the workspace's removal reaches, and
  `/my-command:pr` publishes them into the PR body when Step 6's record says a browser took them, or
  `http` with read-backs of its evidence pages. That is
  about where the *images* live and nothing else: the browser session is still closed by name on
  every exit path, and one that died before its close is swept by the next run. A pair
  named `<view>-before.png` / `<view>-after.png` becomes one before/after row there. What `/my-command:pr`
  publishes is an inspected image rather than merely a captured one, because every tier that
  passes the gate on publishing is a tier that must read its screenshots back.
- <!-- include: shared/approval-own-call.md -->**A command that may need approval goes in its own Bash call** — `git fetch`, `git config`, and, as a narrow exception to the general rule to chain dependent mutations, branch-lifecycle operations such as checkout/switch, pull, remote-branch inspection, and local branch deletion. Folding one into an `&&` chain escalates approval to the whole compound command and costs a turn plus a retry. Put status output, pipes, and follow-up verification in separate read-only calls.<!-- /include -->
