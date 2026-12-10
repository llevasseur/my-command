---
description: Turn claude-proxy's session suggestions into an implemented improvement — read what the agent keeps doing the slow way, hand it to /my-command:task as criteria, escalate the ones whose last fix didn't hold, and flag what shipped as done
argument-hint: "[--range|-r <spec>] [--regressed|-g] [--dry-run|-n] [--here|-h] [--base <branch>] [--draft|-d] [--add|-a <list>] [extra context]"
---

Improve the agentic workflow using evidence instead of intuition. claude-proxy reads every ten recorded sessions and reports what would have reached the same outcome in fewer steps. This command collects those findings, has [judge](judge.md) check them against the raw transcripts, turns the confirmed ones into task criteria, runs `/my-command:task` on them in a subagent per target repo, and records which suggestions were actually applied so the next run doesn't re-propose them.

**This command is advice only.** It reads the suggestions store and nothing else. The ideas a human accepted are built by [work](work.md), which owns the ideas ledger end to end — this command never reads it, never claims an idea, and never marks one.

**A rule firing is not the same as something having gone wrong.** So nothing this command composes comes from unjudged rule output: Step 3 judges every dirty bucket in the range first, and criteria are built from **confirmed** suggestions only. A judge run that fails stops the command rather than degrading into the intuition this whole pipeline exists to replace.

Your input is the text in the `<command-args>` block above. Parse leading flags off the front; anything left over is extra context that steers which pending suggestions to act on (it narrows the work, it never invents work the suggestions don't support).

**The suggestions are the criteria.** Every change this run proposes traces back to something somebody else produced: a suggestion with its own evidence and source sessions. Do not pad the task with improvements you thought of yourself.

**A suggestion whose last fix didn't hold is not a fresh finding.** claude-proxy dates every `done` and reports a suggestion as `regressed` when the rule tripped again across a window recorded entirely after that claim. Those rows get their own track through this command — Step 4's regression block, an escalation ladder that forbids restating the fix that already failed, and a mark in Step 6 that records the attempt chain. Handing a regression to `/my-command:task` as if nobody had tried yet is how the same paragraph gets written into the same file twice.

<!-- include: shared/closing-turn-anchor.md -->**Before the first tool call, anchor the way this run ends.** Put "close the run in a text-only turn" in the harness todo/task list as its own final item — worded on its own, never folded into the work it follows. The todo list is live session state that a compaction carries forward; this prompt is not, so once this run is summarized that item is the only surviving record that an outcome is still owed. **A run another command invoked inline with the `Skill` tool anchors its handback instead**, worded as "hand back to the invoking command in its next turn": a nested run that spends a text-only turn ends the whole assistant turn and strands every step its parent still owes, so the item it carries must not tell it to. A run the user invoked directly, and one dispatched as a subagent, both anchor the text-only close. **Resolve the item in the same tool-call turn as the run's last piece of real work** — the teardown, the final `verify`, the closing `gh` call — so the anchor is already marked completed when that turn returns and the only thing left for the run to do is speak. **Never leave marking it as a call of its own after the work ends.** A run whose last scheduled action is a bookkeeping tool call ends on that call: the mark lands, the message that was meant to follow it does not, and the run records no outcome — the exact failure this anchor exists to prevent, arriving through the anchor itself. Compose the closing message against a task list that is already clean, and if the anchor somehow survives the work, close it alongside whatever you are already calling rather than scheduling a turn for it — a still-open anchor is never a reason to end the run on a tool call.<!-- /include -->

<!-- include-block: shared/step-marker.md -->
### Mark each step as you enter it

**Open every step with its marker, on the first line of the message that enters it:** the word `STEP` in capitals, the number written in the `## Step …` heading you are entering, a slash, and how many `## Step …` headings this command declares — `STEP <n>/<N>`. The marker states the step outright, so the record of this run anchors it exactly instead of inferring it from the words around it.

- **Take `<n>` from the heading, not from a count of the steps you have finished.** `## Step 1.5 — …` writes `1.5` and keeps the fraction. A command whose headings start at `## Step 0 — …` writes `0` for its first step. `<N>` is the number of `## Step …` headings in this command, counting a `Step 0` and a `Step 1.5` like any other.
- **A command with no `## Step …` headings has no marker to write.** A single `## Steps` list declares nothing to anchor against, so open those runs in prose alone.
- **Write the marker on entry, once.** Continuing inside a step you already opened writes nothing. Re-entering a step after a correction writes it again, because that is an entry.
- **Keep naming the step in prose as well.** The prose is the only reading for any message the marker is missing from (ADR 0024). Dropping it to save a line costs the fallback and buys nothing.
<!-- /include-block -->

<!-- include-block: shared/t3-host.md -->
### Running inside T3 Code

**This section applies only when this session can call `mcp__t3-code__*` tools**, which means the agent is hosted by the T3 Code app. With no such tool, skip it: every other step runs exactly as written. T3 runs the same harness and adds tools to it, so the rest of this command still holds. The rules below change only the steps where T3 has a better mechanism. Load a T3 tool with `ToolSearch` (`select:<name>`) before its first call.

- **Who you are decides which rules apply.** Call `t3_worktree_status` once, early. It answers for the *thread*, so it holds for the run the user typed into a T3 thread and for every command that run invokes inline with the `Skill` tool, since they share its session. Below, "the thread's run" means those. A run dispatched with the `Agent` tool, and anything it invokes, is a subagent inside that thread: it uses none of the thread-level tools below (`t3_worktree_handoff`, `watch_pull_request`, `create_threads`) and follows the command as written. Linking a PR is the exception, because it names the thread and is harmless from anywhere.
- **Link every PR this run opens or updates.** Right after `my-command-tools pr` reports a `url`, call `link_pull_request` with that `url`. The verb publishes over REST, so T3 does not see the PR until it is linked, and the thread's PR panel stays empty without it. A run that touches several PRs calls `link_pull_requests` once with all of them.
- **Wait on a PR with `watch_pull_request`, then end the turn.** The thread's run, where it would otherwise block on `gh pr checks --watch`, or on `Monitor`, calls `watch_pull_request` (`until: "checks"` to hand the PR back, `until: "merged"` when this run merges it), and ends its turn with a line saying what it is waiting for. T3 wakes the thread on failed checks, passed required checks, new reviews, and conflicts. Treat that wake as the wait returning and continue from the same step. Do not call `watch_pull_request` again on a wake, and call `unwatch_pull_request` before the run's closing turn. A subagent cannot be woken, so it keeps `gh pr checks --watch`.
- **Dispatch stays on the `Agent` tool.** A wave of `Agent` calls issued together in one turn is a foreground wait, which T3 accepts for same-provider children. `subagent_type` is also what carries each definition's tool boundary and model tier. Use `delegate_task` only when the user asks for a unit on a different provider, or asks for a unit to run in the background. Then pass `isolation: "worktree"` and restate the definition's role in the task, since a delegated child loads no definition.
- **Worktrees: T3's by default, MyCommand's with `--mc-worktree`.** T3's diff panel, PR panel and terminal follow the thread's own worktree. A checkout made by `my-command-tools worktree begin` is invisible to them, and T3 cannot move an existing thread into one: `t3_worktree_handoff` refuses a branch that is already checked out. So the thread's run takes T3's worktree when it needs a fresh one:
  - **The thread is already in one** (`attached: true`), and this run would cut a new branch or works on the branch that worktree holds: that worktree is this run's working root. Do not cut another. Run `my-command-tools worktree begin --branch <its branch> --existing --adopt --bootstrap`, which creates nothing and reports the same `path`, `shotsDir` and bootstrap result a fresh worktree would. T3 owns this checkout, so teardown leaves it in place and the report says so.
  - **The thread is not in one** (`attached: false`) and the command would cut a *new* branch into a worktree: as the last call of this turn, call `t3_worktree_handoff` with the branch name the command would have used, `startFromOrigin: true` (or `baseRef: <base>` with `startFromOrigin: false` for a stacked base), and a `continuationPrompt` holding the invocation the user typed, the outermost command with its flags and criteria, so a nested `/my-command:task` resumes inside the `/my-command:god` or `/my-command:dev` that called it. The thread resumes inside the new worktree and takes the bullet above. Do no work before the handoff that the next turn would need, because the live session ends there.
  - **An existing branch** (`/my-command:fb --target`, `/my-command:review`, `/my-command:revive`, `--existing`) cannot take a handoff, which only ever cuts a new branch. Check it out with MyCommand's flow below.
  - **`--mc-worktree`**, or any subagent run, keeps MyCommand's flow unchanged: `worktree begin`, work by absolute path, `worktree end`. Say in the report that T3's diff panel does not show that checkout. To give it a thread of its own, `t3_thread_launch` with `workspaceStrategy: {type: "existing_worktree", worktreePath: <path>}` binds a new thread to it.
- **Keep the closing-turn rules.** A turn that ends on `t3_worktree_handoff` or `watch_pull_request` is a pause, not this run's close. Its text says where the run stands and what wakes it, and it writes no `RETURN` marker. The run closes once, in the turn that finishes the work.
<!-- /include-block -->

## Flags

- `--range <spec>` / `-r <spec>` — which session buckets to read. One bucket (`9`), a list (`2,3,9`), a span (`2-9`), or a mix (`2-4,9`). **Default: every bucket.**
- `--regressed` / `-g` — narrow the run to the **regression track only**: suggestions whose rule already shipped a dated fix and tripped again anyway. Fresh findings are not read and not composed. It composes with `--range` (narrow to regressions inside those buckets) and with `--dry-run` (report the regression criteria and stop). Without it, regressions and fresh findings both run, regressions first.
- `--dry-run` / `-n` — report the suggestions and the task criteria they compose into, then stop. No subagent, no branch, no PR, and nothing marked. **It still judges** — see Step 3: the criteria are only worth reporting if they came from confirmed findings, and judging records verdicts about transcripts rather than claims that a fix shipped.
- Anything not listed above that `/my-command:task` recognizes is **passed straight through** to every `/my-command:task` invocation in Step 5 — currently `--here` / `-h`, `--base <branch>`, `--draft` / `-d`, and `--add` / `-a <list>`. Read `/my-command:task`'s own Flags section rather than duplicating its list here; this command does not interpret them itself.
- Anything not a recognized flag is extra context.

## Step 1 — Resolve the claude-proxy dependency

<!-- include-block: shared/claude-proxy-checkout.md -->
**claude-proxy is required unless this command declares it optional at its own step** (the last bullet below), and its location is not hardcoded — it comes from the environment, exactly as [revive](revive.md) resolves the transcript store.

- **`CLAUDE_PROXY_STORE` (required)** — the directory the proxy writes session transcripts into. Read it from the environment (`printenv CLAUDE_PROXY_STORE`); never guess a path and never derive one from a repo checkout or clone location.
- **Probe an optional variable as `printenv <NAME> || true`, and never in the same call as the required one.** `printenv A; printenv B` exits on B's status, so one unset optional variable reports the whole probe as failed even though A resolved — a half-success read as a failure, and then re-run. One call per variable, with `|| true` on every optional one.
- Derive the two paths the claude-proxy CLI needs from it: the **log directory** is its parent (the store is `<logDir>/sessions`), and the **claude-proxy checkout** is the directory above that. Confirm the checkout by looking for its `server/package.json`.
- **If `CLAUDE_PROXY_STORE` is unset, or its path is missing, or the derived checkout has no `server/package.json`, stop.** Say which of the three failed, what this command reads through claude-proxy, and that it must be exported in the shell environment — e.g. in `~/.zshrc`:

  ```sh
  export CLAUDE_PROXY_STORE="$HOME/path/to/claude-proxy/logs/sessions"
  ```

  Do not search the filesystem for a claude-proxy checkout yourself, and do not fall back to a hardcoded path.
- **Where a command declares claude-proxy an _optional_ dependency, those three failures mean it is *absent* rather than that the run is over.** Only a command that says so at its own step, and names what it falls back to, may read them that way; anything that does not say otherwise takes the stop above. **An error is still a stop even then.** A store that exists and fails to read or write is not absence — continuing past it writes a second copy of something that already has one, and two stores that each look complete is worse than no store.
<!-- /include-block -->

## Step 2 — Read the pending suggestions

<!-- include-block: shared/batched-discovery.md -->
### Discovery runs as one batched pass

This is a step of the workflow, not a habit to recall. Run it whenever a phase of this command has to look at more than one file.

1. **Enumerate every path, pattern, and probe, then send them as parallel calls in one turn.** Read each file once, and pass every path to a single `git diff <base>...HEAD -- <path> <path> …`. `PreToolUse` gates refuse the serial, re-read, and per-item shapes and explain why when they do.
2. **Re-establish the read-before-write precondition after a compaction.** `Edit` and `Write` reject a file this *session* has not read. Inherited context, a continuation summary, and shell output do not satisfy that precondition, even though the summary reads as though they do. So after any compaction boundary, session continuation, or hand-off into this command, treat the precondition as unmet: enumerate the files the next edit pass will write, `Read` them in one batch (a targeted `offset`/`limit` slice counts), and edit only once that batch returns. Re-running the rejected `Edit` cannot clear the error — the batched `Read` is the fix, and doing it for the whole pass at once is what stops the same rejection repeating file after file.
<!-- /include-block -->

Suggestions carry a status flag: `pending` by default, `done` once applied, `skipped` when deliberately passed over, and `dismissed` once a judge verdict found the rule had misread the session. **Read only the pending ones** — that is what keeps a later `/my-command:improve` over the same range from re-proposing work that already shipped, and it is also what keeps a dismissed misread from coming back as a fresh finding. `-s pending` already excludes all three.

Run the claude-proxy CLI from the checkout you derived, with `LOG_DIR` pinned to the derived log directory so it reads the same store `CLAUDE_PROXY_STORE` points at:

```sh
LOG_DIR="<logDir>" pnpm --filter server suggestions list -s pending -d --json          # every bucket
LOG_DIR="<logDir>" pnpm --filter server suggestions list -r 2-9 -s pending -d --json   # with --range
```

- `-s pending` filters to unapplied suggestions, `-d` adds each one's detail, evidence and source sessions, and `--json` gives the shape to parse. **The CLI reads the log directory directly, so no proxy server needs to be running.**
- The equivalent over HTTP, if a server is already up, is `GET $CLAUDE_PROXY_API/api/sessions/suggestions/status?status=pending&detail=1&range=<spec>` (default `http://127.0.0.1:8788`). Prefer the CLI — it has no liveness precondition.
- Each row carries `bucket`, `label`, `id`, `severity`, `title`, and under `-d` its `detail`, `evidence` and `sources`. `meta.missing` lists buckets in the range that don't exist yet.
- If the range names buckets that don't exist, say which and continue with the ones that do. If **nothing** is pending in the range, stop and say so — that is a real answer, not a failure, and there is no task to run.

### The two fields that decide the track

**Status alone can never tell a regression from a fresh finding, because a regressed row is still `pending`.** The flag records what a *person* claimed; `recurrence` records what the *sessions* did afterwards. A rule marked `done` in bucket 38 and tripping again in bucket 41 reads `status: "pending"` on that bucket-41 row — it has no flag of its own — while carrying `recurrence: "regressed"`. Filtering on status and ignoring the rest is how the same fix gets proposed twice.

So the read above is already enough for the default run: **every row it returns carries `recurrence` and, once a claim exists, `resolved`.** Keep both — do not discard them while reshaping rows into criteria.

- `recurrence` is one of `none`, `historical`, `mixed`, `regressed`. Only `regressed` takes the regression track. `mixed` means the window straddles the claim and proves nothing either way, so it stays an ordinary pending finding; `historical` rows are hidden by the CLI's default `list` and are not this command's business.
- `resolved` is the claim the regression broke: `{ bucket, updated, note }` — the bucket the `done` was recorded on, the ISO timestamp of that mark, and whatever note was written with it (usually a PR URL). This is the only pointer to what was already tried.
- `meta.recurrences` totals the states over the rows returned; report the `regressed` count when there is one.

**With `--regressed` / `-g`**, narrow at the CLI instead of filtering afterwards:

```sh
LOG_DIR="<logDir>" pnpm --filter server suggestions list -s pending --recurrence regressed -d --json
```

`--recurrence` accepts a comma-separated subset of the four states. If `--regressed` was given and nothing is regressed in the range, stop and say so — that is a good outcome, not a failure.

## Step 3 — Judge the dirty buckets before composing any criterion

**A rule firing is not evidence that anything went wrong.** A rule counts calls and node positions; it cannot see what the agent was doing, so it reports a genuine slowdown and a misread with identical confidence. [judge](judge.md) is what tells them apart: it reads the raw transcripts behind each fired suggestion and records **CONFIRMED** with a note written from what the session was actually doing, or **DISMISSED** with the reason the rule misread it.

So the criteria in Step 4 are composed from **judged** suggestions, and this step is what makes them judged. Find the dirty buckets in the range — complete and unjudged — and judge them first:

```sh
LOG_DIR="<logDir>" pnpm --filter server suggestions buckets --dirty --json          # every bucket
LOG_DIR="<logDir>" pnpm --filter server suggestions buckets --dirty -r 2-9 --json   # with --range
```

- **If nothing in the range is dirty, this step is already done.** Every bucket has verdicts; go straight to Step 4. That is the ordinary case once the history is caught up.
- Otherwise run `/my-command:judge -r <the dirty buckets>` — chunked as below when there are many — and let it do the reading, the verdicts, and the recording. Do not read transcripts or compose verdicts here — `/my-command:judge` owns that pipeline, and duplicating it produces two sets of verdicts for one bucket.
- Re-read the suggestions after judging, so Step 4 composes from rows that carry their verdicts and notes rather than from the pre-judgement read in Step 2.

### A failed judge run stops the command

**If judging fails on a bucket — the call errored, a bucket recorded fewer verdicts than it had fired suggestions, or `/my-command:judge` reports it could not finish — stop and bring me in.** Say which bucket, what failed, and what is still unjudged.

**Never fall back to composing criteria from unjudged rule output.** That fallback is the one failure mode this whole step exists to prevent: the dirty flag is the record that nobody has checked these findings against reality, and a silent fallback makes a failed judge run indistinguishable from a clean bill of health. A run that proceeds anyway produces a PR that looks exactly like a well-evidenced one and is not.

### Judge the whole range, however large

**There is no bucket cap.** The range I gave is the range this run judges — never stop, narrow it yourself, or drop buckets to save reading. Backlog size is a cost to report, not a reason to refuse.

- **State the dirty bucket count and rough read cost before starting** — roughly 55 KB of transcripts per bucket, about 180 KB worst case — so a long run is a known one.
- **Dispatch at most 5 buckets per `/my-command:judge` call, sequentially, until every dirty bucket is judged.** Chunking is pacing, not a limit: it bounds one run's reading and makes a failure name a small set, and the run carries on to the next chunk. Re-read the suggestions once, after the last chunk.
- **Amnesty is mine to ask for, never yours to run.** `LOG_DIR="<logDir>" pnpm --filter server suggestions judge --amnesty` records verdicts for transcripts nobody read; name it as an option only if I ask to skip the backlog.

**`--dry-run` / `-n` does not skip this step.** Judging is not marking — it records verdicts about transcripts, not claims that a fix shipped — and the criteria a dry run reports are only worth reporting if they came from confirmed findings. A dry run that skipped judging would report exactly the unjudged criteria this step exists to refuse. The failure stop applies to a dry run unchanged.

## Step 4 — Compose the task criteria

Turn the judged rows into criteria a `/my-command:task` run can implement without going back to the proxy.

### Confirmed suggestions only

- **A dismissed row is excluded entirely.** It is not a criterion, not a weaker criterion, and not a note on someone else's criterion. A dismissal is a verdict that the finding was never true, so there is nothing to fix and nothing to report as deferred.
- **Where a confirmed row carries a judge enrichment note, that note is the criterion's reason.** It was written from the transcripts by an agent that read the nodes the rule pointed at, which makes it better evidence than the rule's generated `detail` — `detail` is arithmetic, the note is what was happening. Keep the `detail` alongside it as the count, but the note is what the criterion argues from.
- Where a confirmed row's note says there was nothing to add beyond the rule's own `detail`, use the `detail`. That is an honest note, not a missing one.

**Split the rows into two tracks first.** A row with `recurrence: "regressed"` goes to the regression track below; everything else composes as an ordinary finding. The regression block leads the brief — a fix that already failed is the more expensive problem, and the subagent should read it before it reads anything else.

### Every criterion, both tracks

1. **Group by what would change.** Several buckets often trip the same rule; that is one improvement with more evidence behind it, not several. Group within a track, never across one — a regressed row and a fresh row for the same rule are two different asks, and merging them loses the instruction not to repeat the prior fix.
2. **Keep the evidence attached.** Each criterion states the behavior to change, the suggestion's own `detail`/`evidence` as the reason, and the `bucket/id` pairs it came from. The subagent has no access to this conversation, so anything unstated is lost.
3. **Say where the change lands.** These suggestions describe how an *agent* works, so the fix is nearly always in instructions — a command in `src/commands/`, an `AGENTS.md` rule, a repo convention — rather than application code. Name the target file when the evidence supports one and say it's undetermined when it doesn't. **Name the repo, too**, not just the path: Step 5 groups by repo, and a bare `AGENTS.md` names a different file in every checkout.
4. **Honor the extra context** as a filter on the pending set: it can narrow which suggestions to act on, and it cannot add criteria the suggestions don't support.
5. **A fix that belongs to a different *checkout* is not out of scope** — Step 5 dispatches it there. Neither is a fix that belongs to claude-proxy's own rule code: that is a defective rule, and the section below gives it a criterion rather than leaving it to circle forever.
6. Report the criteria and the `bucket/id` pairs behind each before going further, with the regression block called out as such.

### The regression track

**Only a `regressed` row enters this track, and a dismissed row never does.** `regressed` means a dated fix did not hold; `dismissed` means the finding was never true in the first place. They are different records with opposite consequences, and conflating them escalates the ladder against a finding nobody ever needed to fix — writing a mechanical gate to prevent something that did not happen. A dismissed row was already excluded above and does not reappear here.

For each `regressed` row, before composing its criterion:

1. **Recover the prior fix.** Read `resolved.note`. When it is a PR URL — it may point at **any** repo, not just the one `/my-command:improve` is running in — read that PR:

   ```sh
   gh pr view <url> --json title,url,files,mergedAt
   gh pr diff <url>
   ```

   Write into the criterion what that PR actually changed: the files it touched and a one-or-two-line summary of the change. **The subagent cannot see this run's reads**, so a prior fix you looked at but did not write down is a prior fix it will unknowingly repeat.
2. **A row with no recoverable prior fix drops to the normal pending track.** If `resolved` is absent, its `note` is empty, or the note is not a resolvable PR URL, there is no original solution to differ from — so there is nothing to escalate against, and the row composes as an ordinary fresh finding. Say in the report that it was regressed but unattributable.
3. **State the rung and require a higher one.** Classify the prior fix on this ladder, by the *mechanism* it used:

   1. **A prose rule** — a paragraph in `AGENTS.md` / `CLAUDE.md` that an agent has to read and remember at the right moment.
   2. **A step in the command** — the behavior is written into the workflow that needs it, so it is triggered by the pipeline rather than recalled.
   3. **A mechanical gate** — a hook, a script, a check in the verify command, a changed tool default: something that fails or fires on its own, with no agent cooperation required.
   4. **Removing the affordance** — the slow path stops existing, so it cannot be taken.

   The criterion names the rung the prior fix sat on (a PR that only edited `AGENTS.md` is rung 1) and requires the new fix to **climb at least one rung**. Restating the prior rule at the same rung is forbidden — including a longer, firmer, better-worded version of it. **This is about mechanism class, not wording.** A rule that was already written down and still not followed does not need to be written down more emphatically; it needs to stop depending on being remembered.
4. **Say what a rung-4 answer would be, even when proposing rung 2 or 3.** If the honest reading is that the rule itself is measuring the wrong thing, the criterion may propose that instead — but it has to say so explicitly rather than quietly implementing nothing.

### A defective rule gets a criterion, not a shrug

A rule that keeps firing on things the transcripts don't support is not noise to be dismissed bucket after bucket forever — it is a **defect in claude-proxy's rule code**, and the dismissal record is the evidence for it. Ask for it:

```sh
LOG_DIR="<logDir>" pnpm --filter server suggestions defects --json
```

When a rule comes back reported defective, **compose it as an ordinary criterion against claude-proxy** — the same shape as every other criterion, just landing in a different checkout:

- **Target** — the claude-proxy checkout derived in Step 1, at `packages/core/src/suggestions.ts`. Name the absolute path, as every criterion does.
- **Evidence** — the buckets the rule was dismissed in and **the dismissal reasons themselves**. Those reasons were written from the transcripts and say exactly what the rule counted versus what was happening; that gap *is* the specification for the fix. A criterion that says "this rule is too noisy" without them is a complaint.
- **The ask** — narrow what the rule matches so the dismissed cases stop firing, without silencing the confirmed ones in the same buckets. Name both sides: a rule that stops reporting a real slowdown is not fixed.

This needs no new dispatch machinery. Step 5 already runs one subagent per repo, and claude-proxy is simply one of those repos.

**This is how a defective rule gets fixed.** Left `pending`, a systematically-wrong rule bills attention on every future `/my-command:improve` run and never resolves (ADR 0032). A suggestion whose fix belongs to claude-proxy's dashboard or recurrence model rather than its rule code stays `pending` and is reported as out of scope; `defects` is the narrow case with an answer.

**`--dry-run` / `-n` stops here**, having judged the dirty buckets in Step 3 and reported the confirmed suggestions — regression track first, with each prior fix and its rung — the dismissals it excluded, any defective rule it would dispatch, and the criteria, and having marked nothing.

## Step 5 — Run the task: one subagent per repo

**Group the criteria by the repo they land in**, then dispatch **one fresh subagent per repo**, each with **`subagent_type: "mycommand-delegate"`**, running `/my-command:task` with that repo's composed criteria and the same pass-through flags exactly as given:

```
/my-command:task <pass-through flags> <the composed criteria for this repo>
```

- **One subagent per repo, not one per suggestion.** The criteria were grouped in Step 4 so each repo gets a single coherent PR. Most runs are one repo and therefore one subagent, exactly as before; more than one is the exception the regression track makes possible.
- **Why more than one repo at all:** the escalation ladder moves work *between* checkouts. A rung-1 prose rule that failed in one repo's `AGENTS.md` is often answered by a rung-2 step in a command that lives in a different repo, or the reverse. Refusing to leave the invoking repo would cap every regression at the rung that already failed.
- The regression block leads each repo's brief, as Step 4 composed it.

### Rules for every dispatch

- **Name the repo explicitly in each subagent's brief** — its absolute checkout path, and that `/my-command:task` is to run with that path as its working directory. Never let a subagent infer which checkout it should edit; an unnamed repo is edited wherever the subagent happens to start.
- **Dispatch one at a time.** The criteria are grouped by repo, so two dispatches in one run are two different checkouts, and their briefs may reference each other across the escalation ladder. The failure this guards against is two `/my-command:task` runs whose changes race — one referencing what the other is still writing, or both editing one file from separate branches.
- Give each subagent everything it needs to act alone — the source sessions each criterion rests on, and for a regression criterion the prior PR, the files it touched, and the rung it must climb past. It has the criteria and the evidence, not this run's proxy reads.
- `/my-command:task` owns the workspace, the verification, the commits and the PR from here. Do not create a worktree, edit files, or commit in this command — that is `/my-command:task`'s pipeline and duplicating it produces two workspaces for one change.
- When each subagent returns, record what it reports: the repo, the branch, the PR number/URL, and **which criteria it actually implemented** versus dropped.

## Step 6 — Flag what shipped

Mark **only** the suggestions the run actually implemented, one call per bucket, with the PR as the note:

```sh
LOG_DIR="<logDir>" pnpm --filter server suggestions mark -r <bucket> -i <id>[,<id>...] -s done -n "<PR url>"
```

- A suggestion the subagent dropped, deferred, or couldn't act on stays `pending` — it should come back on the next `/my-command:improve`. Flagging it now is how real work gets lost.
- Use `-s skipped -n "<why>"` only for a suggestion deliberately passed over for a stated reason, so it stops resurfacing without pretending it was applied.
- **Never mark a dismissed suggestion.** `/my-command:judge` already recorded it as `dismissed`, which is a verdict that the finding was false. Marking it `done` claims a fix that does not exist, and marking it `skipped` records a real finding deliberately deferred. Neither is true, and both are dated claims that later sessions get read against.
- If the subagent opened no PR, mark nothing.
- **A criterion whose fix spanned two repos is marked only once every one of those repos has landed a PR.** If one run lands and another doesn't, the suggestion stays `pending`: half a fix is not a fix, and marking it now resets the dated claim on evidence that doesn't support it.
- **Never mark anything in the ideas ledger from here.** That store belongs to [work](work.md); a slug is not a `bucket/id` and the two stores share nothing.

### Marking a suggestion that had already regressed

A regressed suggestion is being fixed for at least the second time, and the note is the only place that history survives — `resolved` keeps just the most recent claim, so the previous PR is overwritten the moment this one is marked.

```sh
LOG_DIR="<logDir>" pnpm --filter server suggestions mark -r <bucket> -i <id> -s done \
  -n "attempt 2 (rung 1 → rung 3); <new PR url> supersedes <prior PR url>"
```

- **Mark it `done` as normal.** That is what re-dates the claim, so a *third* failure surfaces as a fresh `regressed` row against this attempt rather than staying pinned to the one that already failed.
- **The note carries the chain:** which attempt this is, the rung it climbed from and to, the new PR, and the prior PR it supersedes. Without it the next `/my-command:improve` can see that a fix failed but not that two already have.

Report at the end: the range read, which buckets were judged and how many suggestions were confirmed versus dismissed, how many suggestions were pending, how many were regressed, any defective rule dispatched to claude-proxy, the criteria that shipped, the PR number/URL for each repo, what was marked `done` or `skipped`, and what stays `pending` with why. <!-- include: shared/text-only-turn.md -->Deliver that report in this run's **closing turn** — the terminal step below — rather than alongside the tool call that precedes it.<!-- /include -->

## Notes

- **Never invent an improvement.** If the pending set is thin, the run is small. Padding it with your own ideas breaks the trace from every change back to the sessions that justified it. If you want an idea of your own considered, that is [ideate](ideate.md)'s job — propose it there and let it be signed off, then build it with [work](work.md).
- **The ideas ledger is not this command's store.** [work](work.md) selects, claims, dispatches and marks accepted ideas; `/my-command:improve` reads the suggestions store alone. A run here neither reads nor writes an idea, so there is no interaction between the two to reason about.
- **Marking is a claim about reality.** `done` means the change is in the PR the note points at, in every repo that change needed. Mark after the subagents return, never before they run — and a `done` is *dated*, so marking early doesn't just misreport this suggestion, it makes every session recorded afterwards read as evidence against a fix that wasn't there.
- **Never fall back to a guessed claude-proxy path.** An unset `CLAUDE_PROXY_STORE` is a stop with an explanation, not a search.
- The suggestions are recomputed from every transcript on each read, and buckets are fixed windows of ten numbered oldest-first — so a bucket number means the same sessions tomorrow, and the flags survive the recomputation.
- **A suggestion that keeps tripping after being marked `done` is a `regressed` row, and it has a track of its own** — Step 4's regression block and the escalation ladder. Do not treat it as a new finding and do not treat it as noise. There are only two honest readings, and the criterion has to pick one: the fix didn't hold at the rung it was written at, or the rule is measuring something no change to this repo will address. The first escalates a rung; the second is reported as out of scope and left `pending`.
- **`mixed` is not a weak `regressed`.** A window straddling the claim contains pre-fix sessions, so it proves nothing about whether the fix held — `regressed` deliberately waits for a window recorded entirely afterwards. Treating `mixed` as a regression means escalating against evidence that predates the thing being escalated.
- **`dismissed` and `regressed` are not neighbours on a scale.** `regressed` says a fix was tried and did not hold; `dismissed` says there was never anything to fix. A dismissed row leaves the pipeline at Step 4 and never reaches the ladder, because escalating a rung against a finding that was never true builds a mechanical gate to prevent something that did not happen.
- **An unjudged bucket is not a bucket with nothing wrong in it.** The dirty flag records that nobody has checked, and the two states look identical from the outside — which is exactly why a failed judge run stops the run instead of composing anyway.
- **A defective rule has an exit.** `suggestions defects` is what turns a pattern of dismissals into one criterion against `packages/core/src/suggestions.ts`, so a systematically-wrong rule gets fixed rather than dismissed again on every future run.

## Close the run in a text-only turn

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
