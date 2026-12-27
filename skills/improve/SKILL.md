---
name: improve
description: Turn claude-proxy session suggestions into implemented, evidence-backed workflow improvements — judge every unjudged bucket against its transcripts first, compose criteria from confirmed findings only, escalate suggestions whose previous fix did not hold, dispatch defective rules back at claude-proxy, and mark only shipped work done.
---

# Improve Agent Workflows

Improve the agentic workflow from evidence. claude-proxy reads every ten recorded sessions and reports what would have reached the same outcome in fewer steps. This workflow has `$judge` check those findings against the raw transcripts, turns the confirmed ones into task criteria, runs `$task` on them once per target repository, and marks what shipped so the next run does not re-propose it.

It reads the suggestions store and nothing else. The ideas ledger belongs to `$work`: this workflow never reads, claims, or marks an idea.

Parse leading flags; anything left over is extra context that narrows which pending suggestions to act on and never adds work they do not support.

**The suggestions are the criteria.** Every change traces back to a suggestion with its own evidence and source sessions; add no improvement of your own. A suggestion whose last fix did not hold (`regressed`) takes its own track: step 4's escalation ladder and step 6's attempt chain.

Open the first message of each step with `STEP <n>/<N>`: `<n>` copied from the
step heading as written (`1.5` stays `1.5`), `<N>` the number of step headings.
Write it once per entry, a re-entry after a correction included, and still name
the step in prose.

## Flags

- `--range <spec>` — session buckets to read: `9`, `2,3,9`, `2-9`, or a mix. Default: every bucket.
- `--regressed` — the regression track only. Combines with `--range` and `--dry-run`. Without it both tracks run, regressions first.
- `--dry-run` — judge, report the suggestions and composed criteria, then stop: no subagent, branch, pull request, or mark.
- Flags the task workflow recognizes (working in place, `--base <branch>`, `--draft`, `--add <list>`, and any others in its flag list) pass straight through to every step 5 `$task`.
- Anything else is extra context.

## Step 1 — Resolve the claude-proxy dependency

- Read `CLAUDE_PROXY_STORE` from the environment. Its parent is the **log directory**; the **claude-proxy checkout** is three levels above the log directory (`<checkout>/stacks/claude/logs`), confirmed by its `stacks/claude/server/package.json`.
- A store at the root `logs/sessions` is stale: when the directory two levels above it holds `stacks/claude/server/package.json`, use that directory's `stacks/claude/logs/sessions` for this run, and say in the next message and the report that `CLAUDE_PROXY_STORE` is stale, with both paths and that the user must change it where it is set. Never edit shell or device config.
- pnpm exits 0 when a filter matches no package, so `No projects matched` or empty output is a failed read, never an empty result.
- Unset, a missing path, or no `stacks/claude/server/package.json`: stop, say which failed, and say it must be exported in the shell environment. Never search for a checkout or guess a path.
- Probe any optional variable in its own call with `|| true`.

## Step 2 — Read the pending suggestions

Statuses are `pending`, `done`, `skipped`, and `dismissed` (a judge found the rule misread the session). Read only `pending`. Run the CLI from the checkout with `LOG_DIR` pinned to the log directory (no server needed), in one batched pass:

```sh
LOG_DIR="<logDir>" pnpm --silent --filter @agent-proxy/claude-server suggestions list -s pending -d --json          # every bucket
LOG_DIR="<logDir>" pnpm --silent --filter @agent-proxy/claude-server suggestions list -r 2-9 -s pending -d --json   # with --range
```

- `-d` adds `detail`, `evidence`, and `sources`; each row also has `bucket`, `label`, `id`, `severity`, `title`. `meta.missing` lists buckets that do not exist yet: name them and continue.
- Nothing pending in the range: stop and say so.

A regressed row is still `pending`; only `recurrence` tells it apart. Keep `recurrence` and `resolved` on every row.

- `recurrence`: `none`, `historical`, `mixed`, or `regressed`. Only `regressed` takes the regression track. `mixed` straddles the claim and proves nothing, so it stays an ordinary finding; `historical` is hidden by default and not this workflow's business.
- `resolved`: `{ bucket, updated, note }`, the `done` claim the regression broke; `note` is usually the prior pull request URL.
- Report `meta.recurrences`' `regressed` count when there is one.

With `--regressed`, narrow at the CLI with `--recurrence regressed`; if nothing is regressed, stop and say so.

## Step 3 — Judge the dirty buckets before composing any criterion

A fired rule is not evidence. Criteria come from **judged** suggestions only. Find the complete, unjudged buckets with `suggestions buckets --dirty --json` (plus `-r <spec>` with `--range`).

- **None dirty:** go to step 4.
- **Otherwise:** state the dirty count and read cost (about 55 KB per bucket, 180 KB worst case), then run `$judge -r <buckets>` at most 5 buckets per call, sequentially, until all are judged. Never narrow or drop buckets. Re-read the suggestions once, after the last chunk.
- **A failed judge run stops the workflow.** An errored call, fewer verdicts than fired suggestions, or a judge run that could not finish: name the bucket, what failed, and what is still unjudged, and bring the user in. Never compose criteria from unjudged rule output.
- **Amnesty** (`suggestions judge --amnesty`) records verdicts nobody read. Offer it only if the user asks to skip the backlog.

`--dry-run` still judges, and the failure stop still applies.

## Step 4 — Compose the task criteria

Write criteria a task run can implement without the proxy.

- **Exclude every dismissed row** entirely, not even as a note.
- **A confirmed row's judge note is the criterion's reason**, with its `detail` kept as the count. A note saying it adds nothing beyond `detail` means use `detail`.
- **Split tracks first:** `regressed` rows go to the regression track, which leads the brief; everything else is an ordinary finding.
- Recheck each suggestion against current source and history; drop obsolete or already-fixed findings.

Every criterion, both tracks:

1. **Group by what would change**, within a track and never across one.
2. **Keep the evidence attached:** the behavior to change, the reason, and the `bucket/id` pairs. The subagent sees nothing of this conversation.
3. **Name where it lands:** usually instructions (a command source, an `AGENTS.md` rule, a repository convention). Name the repository and absolute path when the evidence supports one, else say undetermined.
4. **Extra context filters;** it never adds criteria.
5. **Another checkout is in scope** (step 5 dispatches there), and so is a defective claude-proxy rule (below).
6. Report the criteria with their `bucket/id` pairs before going on, the regression block called out.

**The regression track.** Only `regressed` rows enter; a dismissed row never does. For each:

1. **Recover the prior fix** from `resolved.note` (a pull request URL may point at any repository) with `gh pr view <url> --json title,url,files,mergedAt` and `gh pr diff <url>`. Write the files it touched and a one-or-two-line summary into the criterion.
2. **No recoverable prior fix** (`resolved` absent, empty note, or no resolvable URL): compose it as an ordinary finding and report it as regressed but unattributable.
3. **Name the prior fix's rung and require a higher one:**
   1. a prose rule an agent must remember (`AGENTS.md`);
   2. a step written into the workflow that needs it;
   3. a mechanical gate (hook, script, verify check, changed tool default);
   4. removing the affordance, so the slow path no longer exists.

   Restating the rule at the same rung, however much firmer, is forbidden: the rung is the mechanism class, not the wording.
4. **Say what a rung-4 answer would be**, even when proposing rung 2 or 3. If the rule itself measures the wrong thing, propose that explicitly.

**A defective rule gets a criterion.** `suggestions defects --json` lists them. Each becomes an ordinary criterion against claude-proxy:

- **Target:** `stacks/claude/core/src/suggestions.ts` in the step 1 checkout, by absolute path.
- **Evidence:** the buckets it was dismissed in and the dismissal reasons; that gap is the specification.
- **Ask:** narrow what it matches so the dismissed cases stop firing without silencing the confirmed ones in the same buckets.

A fix that belongs to claude-proxy's dashboard or recurrence model stays `pending` and is reported as out of scope.

**`--dry-run` stops here**, reporting the confirmed suggestions (regression track first, with each prior fix and rung), the dismissals excluded, any defective rule, and the criteria. Nothing is marked.

## Step 5 — Run the task: one subagent per repository

Group criteria by repository and dispatch one subagent per repository, one at a time (briefs may reference each other across the ladder):

```
$task <pass-through flags> <the composed criteria for this repository>
```

- One per repository, not per suggestion, so each repository gets one pull request.
- **Name the repository's absolute checkout path in the brief** and tell the task run to work there.
- Each brief stands alone: the criteria, their source sessions, and for a regression the prior pull request, its files, and the rung to climb past. The regression block leads.
- The task run owns the workspace, verification, commits, and pull request. Create no worktree, edit nothing, and commit nothing here.
- Record each return: repository, branch, pull request, and which criteria were implemented versus dropped.

## Step 6 — Flag what shipped

Mark only what was implemented, one call per bucket, with the pull request as the note:

```sh
LOG_DIR="<logDir>" pnpm --silent --filter @agent-proxy/claude-server suggestions mark -r <bucket> -i <id>[,<id>...] -s done -n "<PR url>"
```

- Dropped, deferred, or unactioned suggestions stay `pending`. No pull request means mark nothing.
- `-s skipped -n "<why>"` only for a suggestion deliberately passed over for a stated reason.
- **Never mark a dismissed suggestion**, as `done` or `skipped`.
- A criterion spanning repositories is marked only once every repository landed a pull request.
- Never mark anything in the ideas ledger.
- For a suggestion that had regressed, the note carries the history, since `resolved` keeps only the latest claim: `-n "attempt 2 (rung 1 → rung 3); <new PR url> supersedes <prior PR url>"`.

Report at the end: the range read, buckets judged with confirmed versus dismissed counts, pending and regressed counts, any defective rule dispatched, the criteria shipped, each repository's pull request, what was marked `done` or `skipped`, and what stays `pending` and why.

## Notes

- If the pending set is thin, the run is small. An idea of your own goes to `$ideate`, then `$work`.
- `done` is a dated claim that the change is in the noted pull request in every repository it needed. Mark after the subagents return, never before.
- Buckets are fixed windows of ten sessions numbered oldest-first, so a bucket means the same sessions tomorrow.
- A regressed suggestion has two honest readings: the fix did not hold at its rung (escalate), or the rule measures something no change here can address (report out of scope, leave `pending`).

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
