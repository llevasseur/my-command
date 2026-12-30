---
description: Close the loop on a branch — boot the repo's app, have an agent exercise the change in it, repair what it reports, and re-check until the verdict is green or the rounds run out
argument-hint: "[--rounds <n>] [--no-verify] [--smoke] [what the change was supposed to do]"
---

Verify a branch **against the running app**, not against the diff. Boot it, exercise it, repair
what comes back, re-check. The verdict is advisory: it never blocks a merge.

The text in the `<command-args>` block above: parse leading flags off the front. Anything else
is the **intent** — what the change was supposed to do. Absent, this run infers it.

<!-- include-block: shared/step-marker.md -->
**Open the first message of each step with `STEP <n>/<N>`.** Copy `<n>` from the `## Step` heading as written (`1.5` stays `1.5`, and `0` stays `0`). `<N>` is the number of `## Step` headings in this command. A command with no `## Step` headings writes no marker.
Every step you enter gets its marker, a fractional one such as `2.5` included. Write it once per entry, including a re-entry after a correction, and still name the step in prose.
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

Whenever a phase of this command looks at more than one file:

1. **List every path, pattern, and probe first, then send them as parallel calls in one turn.** Read each file once, and pass every path to a single `git diff <base>...HEAD -- <path> <path> …`. `PreToolUse` gates refuse the serial, re-read, and per-item shapes and explain why when they do.
2. **After a compaction, continuation, or hand-off, `Read` every file the next edit pass will write, in one batch, before editing** (an `offset`/`limit` slice counts). `Edit` and `Write` reject a file this session has not read, and a summary or shell output does not count as a read. Re-running the rejected `Edit` cannot clear the error.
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

### The feature map

<!-- include-block: shared/feature-map.md -->
**A repo with `docs/verify/features/README.md` has a feature map:** an index, plus one file per main feature that says how to reach it, drive it and prove it works. Use it like this:

1. **Read the index before booting, then pick every file whose feature the change touches.** Match the changed files against the source paths under each file's **What it is**, and the changed routes against the index's **Start at** column. A shared module counts for each feature the change can affect through it.
2. **Boot the way the index's *Start the app* section says.** Shell exports do not carry over to the next call, so put them in the same call as `my-command-tools app start`. Run its setup only against services on this machine, and run its cleanup after `app stop` on every exit path.
3. **Give the verifier the absolute paths of the index and the picked files,** not their text. When no file matches, give it the index alone and say so in the report. Name the map files this branch added or changed, and ask it to follow each of those literally, in order.
4. **The criteria decide the verdict, and the map only says how to get there.** A map step the app no longer matches comes back as a `map: <file> | <what differs>` line. When this branch caused the difference, correct the file, commit it, and have the verifier follow it once more. When it did not, name it in the report and leave the file alone.

**Without a map nothing changes.** Only when the app was booted, add at most one line to the report suggesting `/my-command:task-bootstrap`.
<!-- /include-block -->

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
tools and copies its screenshots into the `shotsDir`. Everything
else here is unchanged — the contract, `app start`, one verifier spawned once, repair in this
run, and `shots record` — so `/my-command:pr` publishes those screenshots exactly as it publishes
`playwright` ones. Hand it the `playwright-cli` command and a session name as well when `doctor`
reports one: it records the clean pass with them, and falls back to them if the preview tools do
not load. The sweep below still runs, since
it only touches `playwright-cli` sessions.

Then `my-command-tools browser session --round 1` for the name this round opens under. `Agent`
with `subagent_type: "mycommand-verifier"`. Hand it, and nothing else:

- the intent, stated as given or inferred,
- the changed-file list,
- the run contract, or the detected boot and port,
- **the feature map paths Step 2 picked**, when the repo has a map,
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
line, a path to its evidence, and the screenshots it saved. **On `playwright` and `t3-preview` it also reads each
of those screenshots back, one `saw:` line per shot above the verdict, in three parts split by
` | `: the filename, a label naming what the shot is, and one sentence on what it proves.** A
`green` on a browser tier is not reachable without it, and a screenshot contradicting the intent
makes the verdict `red` however the DOM assertions read. A reply with shots, a browser
tier, and no `saw:` lines has not looked at its own evidence — message it back for them rather
than accepting the verdict; so has one whose `saw:` lines carry a filename and nothing else. It
also lists what the round could not prove, one `gap:` line each, and any map step the app no
longer matches, one `map:` line each. **The `http` tier reads its
screenshots back the same way**, and the same rule sends a reply with `http` shots and no `saw:`
lines back for them. <!-- include: shared/http-tier-evidence.md -->**The `http` tier photographs its exchanges, not the app.** It writes every HTTP exchange it ran (method, URL, status, key headers, body, and each assertion with pass or fail) into an evidence HTML page in the `shotsDir`, screenshots that page with the device's `playwright-cli`, and reads each image back as a `saw:` line plus `gap:` lines, exactly as `playwright` does. When the run contract declares an `api` object, it runs the repo's own `api.suite` instead of ad hoc `curl` and screenshots the `api.report` HTML and each `api.journal` URL. With no `playwright-cli` it records a `gap:` and saves no image, and it never installs one. `/my-command:pr` publishes an `http` run's screenshots only when they carry `saw:` lines, captioned as rendered from recorded HTTP exchanges and not loaded in a browser (ADR 0035).<!-- /include --> `static`
and rounds that saved no screenshots carry neither. **Read the evidence path only when you need
it.** Do not ask for logs in the reply.

<!-- include: shared/clean-pass.md -->**A `green` on `playwright` or `t3-preview` comes with one short video of the whole feature.** After the round is green, the verifier plays one scripted pass from the starting route to the final result, at the pace of a person using the app, and saves it as `clean-pass.<ext>` in the `shotsDir`. It follows `my-command-tools section clean-pass` and records no other round, and `/my-command:pr` publishes only that file, from a run recorded as `green`. The reply names it on a `recording:` line, or carries a `gap:` line saying no video was recorded and why. When a green reply has neither, look for the file in the `shotsDir`, and when it is not there add `--gap "No video of the clean pass was recorded."` to `shots record`. A missing or failed recording never changes the verdict and never costs a round. `http` and `static` record nothing.<!-- /include -->

## Step 5 — Repair, then re-check

Repair happens **here**, in this run's own context, which holds the intent. The verifier never
edits code.

Each round:

1. `green` → stop. Go to Step 6.
2. `unverified` or `skipped` → stop. Neither improves by repeating.
   A `map:` line this branch caused is the exception to both stops: correct the file, commit it,
   and spend one round having the verifier follow it.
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
carry the worktree path. A run stops only what `app start` recorded, never by name with
`pkill`/`killall`.

**Then record what this loop did, in the same turn:**

```
my-command-tools shots record --tier <tier> --verdict <verdict> --rounds <n> \
  --saw-file <every round's reply, saved in round order> \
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

**Record right after the last round, before any other commit.** The record keeps `HEAD` as the
commit that was verified, and `/my-command:pr` ties the published evidence to it.

**One line per screenshot, carrying the verifier's last `saw:` payload for that file
verbatim, and one gap per `gap:` line.** `/my-command:pr` publishes those words under each image and never
writes its own. The last line for a file wins, and a `--shot` wins over a `--saw-file` line.

<!-- include: shared/label-every-shot.md -->**Every screenshot has a label and a sentence before anything is published.** Save the verifier's reply, with its `saw:` and `gap:` lines unchanged, to a file with `Write`, and pass that file as `shots record --saw-file <path>` instead of retyping each line as a `--shot`. Lines go missing when a long round is retyped. While any image in the run has no line, `shots record` refuses and writes nothing. It lists each such image under `undescribed`, by its absolute path in the shots folder. For each one, open the image at that path with `Read` (in the shots folder, never on the PR) and write `--shot "<file> | <label> | <sentence>"` from what it shows: a label of a few words that names the view, and one sentence on what it proves, or a sentence that says it proves nothing. Then record again. To add a missing line to a run that is already recorded, use `shots describe --shot "<absolute path> | <label> | <sentence>"`.<!-- /include -->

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
- the map files used and any `map:` line, or the one-line `/my-command:task-bootstrap` suggestion when the
  repo has no map,
- the evidence path, and the clean pass recording by path, or the gap that says why there is none,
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
