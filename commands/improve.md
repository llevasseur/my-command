---
description: Turn claude-proxy's session suggestions into an implemented improvement — read what the agent keeps doing the slow way, hand it to /my-command:task as criteria, escalate the ones whose last fix didn't hold, and flag what shipped as done
argument-hint: "[--range|-r <spec>] [--regressed|-g] [--dry-run|-n] [--here|-h] [--base <branch>] [--draft|-d] [--add|-a <list>] [extra context]"
---

Improve the agentic workflow from evidence. claude-proxy reads every ten recorded sessions and reports what would have reached the same outcome in fewer steps. This command has [judge](judge.md) check those findings against the raw transcripts, turns the confirmed ones into task criteria, runs `/my-command:task` on them in one subagent per target repo, and marks what shipped so the next run does not re-propose it.

It reads the suggestions store and nothing else. The ideas ledger belongs to [work](work.md): this command never reads, claims, or marks an idea.

Your input is the text in the `<command-args>` block above. Parse leading flags off the front; anything left over is extra context that narrows which pending suggestions to act on and never adds work they do not support.

**The suggestions are the criteria.** Every change traces back to a suggestion with its own evidence and source sessions; add no improvement of your own. A suggestion whose last fix did not hold (`regressed`) takes its own track: Step 4's escalation ladder and Step 6's attempt chain.

<!-- include-block: shared/step-marker.md -->
**Open the first message of each step with `STEP <n>/<N>`.** Copy `<n>` from the `## Step` heading as written (`1.5` stays `1.5`, and `0` stays `0`). `<N>` is the number of `## Step` headings in this command. A command with no `## Step` headings writes no marker.
Every step you enter gets its marker, a fractional one such as `2.5` included. Write it once per entry, including a re-entry after a correction, and still name the step in prose.
<!-- /include-block -->

Inside T3 Code (this session can call `mcp__t3-code__*` tools), run `my-command-tools section t3-host` before the first step and follow it alongside this command.

## Flags

- `--range <spec>` / `-r <spec>` — session buckets to read: `9`, `2,3,9`, `2-9`, or a mix. Default: every bucket.
- `--regressed` / `-g` — the regression track only. Combines with `--range` and `--dry-run`. Without it both tracks run, regressions first.
- `--dry-run` / `-n` — judge, report the suggestions and composed criteria, then stop: no subagent, branch, PR, or mark.
- Flags `/my-command:task` recognizes (`--here`/`-h`, `--base <branch>`, `--draft`/`-d`, `--add`/`-a <list>`, and any others in its Flags section) pass straight through to every Step 5 `/my-command:task`.
- Anything else is extra context.

## Step 1 — Resolve the claude-proxy dependency

<!-- include-block: shared/claude-proxy-checkout.md -->
**claude-proxy is required unless this command declares it optional at its own step** (the last bullet below), and its location is not hardcoded — it comes from the environment, exactly as [revive](revive.md) resolves the transcript store.

- **`CLAUDE_PROXY_STORE` (required)** — the directory the proxy writes session transcripts into. Read it from the environment (`printenv CLAUDE_PROXY_STORE`); never guess a path and never derive one from a repo checkout or clone location.
- **Probe an optional variable as `printenv <NAME> || true`, and never in the same call as the required one.** `printenv A; printenv B` exits on B's status, so one unset optional variable reports the whole probe as failed even though A resolved — a half-success read as a failure, and then re-run. One call per variable, with `|| true` on every optional one.
- Derive the two paths the claude-proxy CLI needs from it: the **log directory** is its parent (the store is `<logDir>/sessions`), and the **claude-proxy checkout** is three levels above the log directory (`<checkout>/stacks/claude/logs`). Confirm the checkout by looking for its `stacks/claude/server/package.json`.
- **A store at the checkout's root `logs/sessions` is stale.** claude-proxy writes to `stacks/claude/logs/sessions`, and the root directory still holds old transcripts, so it looks valid. When the directory two levels above the store holds `stacks/claude/server/package.json`, use that directory's `stacks/claude/logs/sessions` for this run. Say so in your next message and in the report: `CLAUDE_PROXY_STORE` is stale, its value, the live path, and that it needs changing wherever it is set (the shell profile, or `env` in `~/.claude/settings.json`). Never edit either yourself.
- **Run the CLI as `pnpm --silent --filter @agent-proxy/claude-server <script>` from the checkout.** pnpm exits 0 when a filter matches no package, so `No projects matched` or empty output is a failed read, never an empty result.
- **If `CLAUDE_PROXY_STORE` is unset, or its path is missing, or the derived checkout has no `stacks/claude/server/package.json`, stop.** Say which of the three failed, what this command reads through claude-proxy, and that it must be exported in the shell environment — e.g. in `~/.zshrc`:

  ```sh
  export CLAUDE_PROXY_STORE="$HOME/path/to/claude-proxy/stacks/claude/logs/sessions"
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

Statuses are `pending`, `done`, `skipped`, and `dismissed` (a judge found the rule misread the session). Read only `pending`; `-s pending` excludes the other three. Run the CLI from the derived checkout with `LOG_DIR` pinned to the derived log directory (no server needed):

```sh
LOG_DIR="<logDir>" pnpm --silent --filter @agent-proxy/claude-server suggestions list -s pending -d --json          # every bucket
LOG_DIR="<logDir>" pnpm --silent --filter @agent-proxy/claude-server suggestions list -r 2-9 -s pending -d --json   # with --range
```

- `-d` adds `detail`, `evidence`, and `sources`; each row also has `bucket`, `label`, `id`, `severity`, `title`. `meta.missing` lists buckets that do not exist yet: name them and continue.
- Over HTTP, if a server is up: `GET $CLAUDE_PROXY_API/api/sessions/suggestions/status?status=pending&detail=1&range=<spec>` (default `http://127.0.0.1:8788`). Prefer the CLI.
- Nothing pending in the range: stop and say so.

### The two fields that decide the track

A regressed row is still `pending`; only `recurrence` tells it apart. Keep `recurrence` and `resolved` on every row.

- `recurrence`: `none`, `historical`, `mixed`, or `regressed`. Only `regressed` takes the regression track. `mixed` straddles the claim and proves nothing, so it stays an ordinary finding; `historical` is hidden by default and not this command's business.
- `resolved`: `{ bucket, updated, note }`, the `done` claim the regression broke; `note` is usually the prior PR URL and the only pointer to what was tried.
- Report `meta.recurrences`' `regressed` count when there is one.

With `--regressed`, narrow at the CLI (`--recurrence` takes a comma-separated subset); if nothing is regressed, stop and say so:

```sh
LOG_DIR="<logDir>" pnpm --silent --filter @agent-proxy/claude-server suggestions list -s pending --recurrence regressed -d --json
```

## Step 3 — Judge the dirty buckets before composing any criterion

A rule cannot see what the agent was doing, so a fired rule is not evidence. Criteria come from **judged** suggestions only: `/my-command:judge` reads each transcript and records CONFIRMED with a note, or DISMISSED with a reason. Find the complete, unjudged buckets:

```sh
LOG_DIR="<logDir>" pnpm --silent --filter @agent-proxy/claude-server suggestions buckets --dirty --json          # every bucket
LOG_DIR="<logDir>" pnpm --silent --filter @agent-proxy/claude-server suggestions buckets --dirty -r 2-9 --json   # with --range
```

- **None dirty:** go to Step 4.
- **Otherwise:** state the dirty count and read cost (about 55 KB per bucket, 180 KB worst case), then run `/my-command:judge -r <buckets>` at most 5 buckets per call, sequentially, until all are judged. There is no cap: never narrow or drop buckets. Read no transcripts and compose no verdicts here. Re-read the suggestions once, after the last chunk.
- **A failed judge run stops the command.** An errored call, fewer verdicts than fired suggestions, or `/my-command:judge` reporting it could not finish: name the bucket, what failed, and what is still unjudged, and bring me in. Never compose criteria from unjudged rule output.
- **Amnesty** (`suggestions judge --amnesty`) records verdicts nobody read. Offer it only if I ask to skip the backlog.

`--dry-run` still judges, and the failure stop still applies: judging records verdicts, not fixes.

## Step 4 — Compose the task criteria

Write criteria a `/my-command:task` run can implement without the proxy.

- **Exclude every dismissed row** entirely, not even as a note.
- **A confirmed row's judge note is the criterion's reason**, with its `detail` kept as the count. A note saying it adds nothing beyond `detail` means use `detail`.
- **Split tracks first:** `regressed` rows go to the regression track, which leads the brief; everything else is an ordinary finding.

### Every criterion, both tracks

1. **Group by what would change**, within a track and never across one.
2. **Keep the evidence attached:** the behavior to change, the reason, and the `bucket/id` pairs. The subagent sees nothing of this conversation.
3. **Name where it lands:** usually instructions (a command in `src/commands/`, an `AGENTS.md` rule, a repo convention). Name the repo and absolute path when the evidence supports one, else say undetermined.
4. **Extra context filters;** it never adds criteria.
5. **Another checkout is in scope** (Step 5 dispatches there), and so is a defective claude-proxy rule (below).
6. Report the criteria with their `bucket/id` pairs before going on, the regression block called out.

### The regression track

Only `regressed` rows enter; a dismissed row never does, because escalating against a finding that was never true builds a gate for nothing. For each:

1. **Recover the prior fix** from `resolved.note`. A PR URL may point at any repo:

   ```sh
   gh pr view <url> --json title,url,files,mergedAt
   gh pr diff <url>
   ```

   Write the files it touched and a one-or-two-line summary into the criterion; the subagent cannot see this read.
2. **No recoverable prior fix** (`resolved` absent, empty note, or no resolvable PR URL): compose it as an ordinary finding and report it as regressed but unattributable.
3. **Name the prior fix's rung and require a higher one:**
   1. a prose rule an agent must remember (`AGENTS.md`/`CLAUDE.md`);
   2. a step written into the command that needs it;
   3. a mechanical gate (hook, script, verify check, changed tool default);
   4. removing the affordance, so the slow path no longer exists.

   Restating the rule at the same rung, however much firmer, is forbidden: the rung is the mechanism class, not the wording.
4. **Say what a rung-4 answer would be**, even when proposing rung 2 or 3. If the rule itself measures the wrong thing, propose that explicitly rather than implementing nothing.

### A defective rule gets a criterion

```sh
LOG_DIR="<logDir>" pnpm --silent --filter @agent-proxy/claude-server suggestions defects --json
```

A rule reported defective becomes an ordinary criterion against claude-proxy:

- **Target:** `stacks/claude/core/src/suggestions.ts` in the Step 1 checkout, by absolute path.
- **Evidence:** the buckets it was dismissed in and the dismissal reasons themselves; that gap is the specification.
- **Ask:** narrow what it matches so the dismissed cases stop firing without silencing the confirmed ones in the same buckets.

Otherwise a wrong rule bills attention on every run and never resolves (ADR 0032). A fix that belongs to claude-proxy's dashboard or recurrence model stays `pending` and is reported as out of scope.

**`--dry-run` stops here**, reporting the confirmed suggestions (regression track first, with each prior fix and rung), the dismissals excluded, any defective rule, and the criteria. Nothing is marked.

## Step 5 — Run the task: one subagent per repo

Group criteria by repo and dispatch one subagent per repo with `subagent_type: "mycommand-delegate"`, one at a time (briefs may reference each other across the ladder, and concurrent runs would race):

```
/my-command:task <pass-through flags> <the composed criteria for this repo>
```

- One subagent per repo, not per suggestion, so each repo gets one PR. More than one repo happens because the ladder can move a fix between checkouts.
- **Name the repo's absolute checkout path in the brief** and tell `/my-command:task` to run there.
- Each brief stands alone: the criteria, their source sessions, and for a regression the prior PR, its files, and the rung to climb past. The regression block leads.
- `/my-command:task` owns the workspace, verification, commits, and PR. Create no worktree, edit nothing, and commit nothing here.
- Record each return: repo, branch, PR number/URL, and which criteria were implemented versus dropped.

## Step 6 — Flag what shipped

Mark only what was implemented, one call per bucket, with the PR as the note:

```sh
LOG_DIR="<logDir>" pnpm --silent --filter @agent-proxy/claude-server suggestions mark -r <bucket> -i <id>[,<id>...] -s done -n "<PR url>"
```

- Dropped, deferred, or unactioned suggestions stay `pending`. No PR means mark nothing.
- `-s skipped -n "<why>"` only for a suggestion deliberately passed over for a stated reason.
- **Never mark a dismissed suggestion**, as `done` or `skipped`.
- A criterion spanning repos is marked only once every repo landed a PR.
- Never mark anything in the ideas ledger.

### Marking a suggestion that had already regressed

`resolved` keeps only the latest claim, so the note carries the history. Mark `done` as normal (re-dating the claim so a third failure shows against this attempt):

```sh
LOG_DIR="<logDir>" pnpm --silent --filter @agent-proxy/claude-server suggestions mark -r <bucket> -i <id> -s done \
  -n "attempt 2 (rung 1 → rung 3); <new PR url> supersedes <prior PR url>"
```

Report at the end: the range read, buckets judged with confirmed versus dismissed counts, pending and regressed counts, any defective rule dispatched, the criteria shipped, each repo's PR, what was marked `done` or `skipped`, and what stays `pending` and why. <!-- include: shared/text-only-turn.md -->Deliver that report in this run's **closing turn** — the terminal step below — rather than alongside the tool call that precedes it.<!-- /include -->

## Notes

- If the pending set is thin, the run is small. An idea of your own goes to [ideate](ideate.md), then [work](work.md).
- `done` is a dated claim that the change is in the noted PR in every repo it needed. Mark after the subagents return, never before.
- An unset `CLAUDE_PROXY_STORE` is a stop with an explanation, never a guessed path.
- Suggestions are recomputed on each read, and buckets are fixed windows of ten sessions numbered oldest-first, so a bucket means the same sessions tomorrow and the flags survive.
- A regressed suggestion has two honest readings: the fix did not hold at its rung (escalate), or the rule measures something no change here can address (report out of scope, leave `pending`).

## Close the run in a text-only turn

<!-- include-block: shared/closing-turn.md -->
**How a run ends depends on how it was invoked.** A message with text and zero tool calls ends the assistant's turn, and only such a message records an outcome.

- **Outermost** (the user typed this command) **and subagent** (dispatched with the `Agent` tool): close in a text-only turn. Make the last tool call, let it return, then reply with text alone.
- **Nested inline** (another command invoked this one with the `Skill` tool): this run hands back without spending a text-only turn. Write the report and the marker as text in the same message as the parent's next tool call. A text-only turn here would strand the parent's remaining steps.

In every case:

- **Anchor the ending before the first tool call.** Add "close the run in a text-only turn" (nested: "hand back to the invoking command in its next turn") to the todo list as its own last item. Mark it done in the same turn as the last real work, never in a tool call of its own.
- Every exit goes through this step: shipped, nothing to do, a gate failing, blocked, refused, or waiting for my answer. A run that stopped early says where it stopped and what is on the branch, and names `/my-command:revive <thread id>` when the thread id is known.
- The first line states the outcome on its own. Detail follows.
- The last line, alone and written exactly once, is `RETURN /<command>`: the name this run was invoked under, with any namespace prefix.
- My messages, and recap prompts or system notices after a compaction, get a text-only reply before any more tool calls. A compaction boundary is a checkpoint, not an ending: say where the run stands, and restore the anchor if it was lost.
- After a `SendMessage` or `Agent` call returns, close in a message of your own. Their output is not this turn.
<!-- /include-block -->
