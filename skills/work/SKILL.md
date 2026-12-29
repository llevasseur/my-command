---
name: work
description: Build the ideas a human accepted — select them by slug or by area from the hosted ideas ledger, claim each one before any code is written, dispatch one downstream run per idea — the task workflow by default, the merge workflow on request — in waves that cannot collide, and mark each shipped idea against its own pull request.
---

# Build Accepted Ideas

Build the ideas a human signed off on. `$ideate` proposes, a human accepts, and this workflow turns each accepted idea into its own downstream run, branch, and pull request, claiming it in the ledger first so no second run builds it. The downstream workflow is `$task`, or `$god` under `--delegate god`, which also merges.

This workflow owns the ideas ledger and never reads a suggestion; `$improve` owns the suggestions store (ADR 0028).

Parse leading flags; anything left over is extra context that narrows how the selected ideas are built and never adds work.

**The accepted ideas are the criteria.** Add no improvement of your own, and never act on a `proposed` or `rejected` idea. Each idea gets its own subagent, branch, and pull request; ideas whose file scopes do not overlap run concurrently.

Open the first message of each step with `STEP <n>/<N>`: `<n>` copied from the
step heading as written (`1.5` stays `1.5`), `<N>` the number of step headings.
Write it once per entry, a re-entry after a correction included, and still name
the step in prose.

## Flags

**Selection.** Both selectors together select the union, deduplicated; the report says which selector brought in each slug.

- `--idea <slug>[,<slug>...]` — the named ideas (slugs, never titles). Each must be on the ledger and available, or the run stops (step 2).
- `--area <area>[,<area>...]` — every available idea in those areas: the seeded `ui-ux`, `infrastructure`, `code-quality`, `services`, `commands`, any area an ideation run invented, and `Unfiled` for rows with no area. Filter here against one unnarrowed read; never loop the read per area.
- **No selector:** every available idea for the repository, capped by `--max`.

**Scope.**

- `--repo <slug>` — the repository filter, defaulting to the `origin` remote's slug. Never a checkout path; the ledger is shared across machines.
- `--max <n>` — default 5, applied only with no selector. Over the cap, stop and report the available count, the per-area breakdown, and that `--area`, `--idea`, or `--max` narrows it. A named selection is never capped.
- `--dry-run` — report the selection, scopes, dependencies, downstream workflow, and schedule, then stop: no claim, subagent, branch, pull request, or mark.

**Downstream.**

- `--delegate task|god` — `task` (default; stops at an open pull request) or `god` (merges into the merge target without asking). `god` must be typed, never inherited; announce that the run will merge and how many ideas.
- `--defer-checks` — set by `$manage`, not typed: hand back the last wave's ideas with their claims and deploys unchecked, and leave this run's own summary unchecked too.
- `--into <branch>` — the merge target forwarded to each `$god`; dropped and reported under `task`. Without it `$god` uses the default branch. It is never the cut point (`--base` is).
- Other downstream flags (working in place, `--base <branch>`, `--draft`, `--add <list>`, and any in the task or merge workflow's flag list) pass straight through. Working in place forces serial dispatch. **`--draft` with `--delegate god` is a stop:** `$god` rejects drafts; suggest the default delegate with `--draft`.
- Anything else is extra context.

## Step 1 — Resolve the ledger

The ledger sits behind claude-proxy's `operator` Worker. A device that cannot reach it does no ideas work; a local copy would be a divergent private ledger.

- `IDEAS_TOKEN` (required; `CONCEPTS_TOKEN` accepted) and `IDEAS_URL` (required; `CONCEPTS_URL` accepted), since ideas and concepts share one Worker.
- Probe with `printenv IDEAS_URL || true`, then `printenv CONCEPTS_URL || true`, as separate calls. **Never print a token**; check only that one is set.
- Neither address or neither token: stop, name both variables, and say they must be exported in the shell environment. Never search for an `ideas.json` or fall back to a committed ideas document or a device-local ledger.

Reach the ledger through one of three equivalent routes, in this order:

1. **The ideas hooks** (`ideas-read.mjs`, `ideas-claim.mjs`, `ideas-mark.mjs`) in the hooks directory `my-command-tools doctor` reports, when installed. Each reads the address and token from the environment; never pass a token on the command line. Each prints one status line and always exits 0: read the first line as the outcome (`read:`, `claimed:`, `marked:` are successes; a line starting `not ` carries the cause). Each retries once on its own, so never re-run a whole step to recover.
2. **The ideas MCP tools** (`ideas_list` with `available: true`, `ideas_claim`, `ideas_mark`), which need no checkout.
3. **The claude-proxy `ideas` CLI**, run as `pnpm --silent --filter @agent-proxy/claude-server ideas …` from the checkout that holds `CLAUDE_PROXY_STORE` at `stacks/claude/logs/sessions` (confirm it has `stacks/claude/server/package.json`). A store at the root `logs/sessions` is stale: when the directory two levels above it holds `stacks/claude/server/package.json`, use that directory's `stacks/claude/logs/sessions` for this run, and say in the next message and the report that `CLAUDE_PROXY_STORE` is stale, with both paths and that the user must change it where it is set. Never edit shell or device config. claude-proxy is an **optional** dependency here: an unset variable or a missing checkout means use the routes above, but a store that exists and fails to read is a stop. The `ideas` operations take no log-directory variable.

## Step 2 — Select the ideas

Read the available ideas once, unnarrowed by area, in one batched pass: `ideas-read.mjs --available --repo <slug>` (or the equivalent route).

- **A failed read is a stop here**: report the cause the route named.
- `<slug>` is the remote slug or `--repo`, never a path.
- `--available` returns `accepted` plus ideas whose claim expired. Every such row was once `accepted`, so the sign-off rule holds, and an idea a dead run was holding comes back. Do not narrow it to `accepted` (strands those) or widen it to `accepted,claimed` (takes live claims).
- Read nothing else: not `proposed`, `rejected`, `shipped`, or a live `claimed`. `--idea` selects from the available set; it admits nothing into it.
- Never pass an area to the read: it matches one area, cannot express `Unfiled`, and cannot tell an empty area from a misspelled one.

Select against what the read returned, since it has no slug filter:

- **No selector:** every row, then apply `--max` (stop if over, with the per-area breakdown, `Unfiled` counted separately).
- **`--idea`:** the row whose slug matches exactly as written; a near-miss is a miss.
- **`--area`:** rows whose area is listed; `Unfiled` matches rows with no area.
- **Both:** the union, deduplicated by slug.

**A named slug that does not resolve is a stop**, on the first one, before dispatching anything. Report the slug and its actual state:

- **Not on the ledger:** unknown; list the repository's available slugs.
- **Not available:** name the status. `proposed` needs a sign-off on the dashboard's Advice page; `rejected` is not overturned here; `shipped` already landed (its pull request is in the note).
- **`claimed` by a live holder:** a skip, not a stop. Name the holder and since-when; never build it or work around the holder.

**An area that does not exist is a stop.** Decide existence against the areas on the ledger for this repository (`Unfiled` exists whenever an area-less row does), and list every existing area with its available count. An existing area with nothing available is not a stop: say so and carry on. An empty selection overall is ordinary: say so and stop.

## Step 3 — Compose each idea's brief

One idea is one criterion group; never group ideas because they share a repository, a file, or a theme.

Take the brief from the ledger with the `ideas prompt --slug <slug>` operation. It assembles the title, rationale, citations, claim lines, and the human's `comment` verbatim as build criteria that override the rationale.

- Pass the prompt through as the brief's body, unparaphrased and unreordered.
- An idea is a proposal, not a spec: pass named mechanisms through and say what is undetermined rather than designing it.
- State that the criterion is idea-sourced, backed by the recorded sign-off, and covers this idea alone.
- This workflow adds the lane and base branch (step 4), the repository, and its absolute checkout path.

Record per idea:

- **File scope:** paths the idea creates or changes, as concretely as it supports (files, a directory or glob, or *undetermined*), from its rationale, evidence, and a read of the repository. An undetermined scope conflicts with everything in its repository.
- **Stated dependencies:** another selected idea whose output (design tokens, a control primitive, a shared component, an API or CLI surface, a config key) this idea's own rationale says it consumes. Inferred dependencies do not count.

Ideas in different repositories never conflict.

**`--dry-run` stops here**, reporting the slugs and their selectors, scopes, dependencies, and the schedule step 4 would use (concurrent, waiting, and each stacked idea's base). It claims nothing.

## Step 4 — Schedule, claim, and dispatch

One subagent per idea, running the resolved downstream workflow with that idea's brief and the pass-through flags as given:

```
$task --worktree <path> --defer-checks <pass-through flags> <the composed brief for this idea>
Work through absolute paths under that worktree. Do not create a worktree.
```

Under `--delegate god` it is `$god` with the run's `--into` added. `$god` runs `$task` and adds the merge, so every rule below holds under both.

**Make each idea's workspace here, before its subagent exists:** `my-command-tools worktree begin --branch <the claimed branch> --bootstrap`, and pass the reported path as `--worktree <path>`. Siblings run at once, so one that hits a worktree refusal teaches the others nothing. The downstream run reports the path as still standing; remove it here once the wave is collected.

Only two things make one idea wait:

1. **Overlapping file scopes in the same repository:** the same file, or one's glob or directory containing the other's paths. Undetermined overlaps everything in its repository.
2. **A stated dependency:** the consumer waits even with no shared file.

Same repository, related-sounding, or same ideation run is not a conflict. Never schedule on a clean trial merge: a stacked idea merges cleanly and then references something absent from its base. When unclear, serialize.

- **Waves:** ideas that conflict with nothing else in the wave or still unfinished go out together, one subagent each. Read every result before the next wave; a failure informs the next wave and never abandons running ones.
- **Checks never hold a wave.** Each unit returns with its claims and its deploy marked as not checked yet, and this run checks them beside the next wave:

  - **Claims:** for each unit that changed something, `my-command-tools claims record --unit <agent id>` prints a `brief`. Hand it word for word to a fresh read-only subagent (the grader agent where installed), started together with the next wave and not counted against the concurrency cap. A claim that is only unsupported is corrected in this run's report and holds nothing. The verb reads Claude Code transcripts only: when it refuses, report that unit's claims as not checked.
  - **Deploy:** for each merged unit, `my-command-tools deploy-check --pr <number> --limit 0` before each wave. It reads once and does not wait. When `matched` names something that is not the deploy, report the deploy as not checked.
  - **A unit is broken** when the check shows its code is wrong, or its deploy failed. A failed step that is not the deploy, such as a notification after it, is reported and breaks nothing. Hold every unit not yet started that depends on it, directly or through another. Leave running and independent units alone.
  - **One fix per broken unit,** dispatched beside the next wave: `$god --defer-checks` cut from the merge target and landing on it, or `$fb --target <branch> --defer-checks` while the unit's pull request is open. Its criteria are that one claim and its evidence, and it reproduces the problem first. When it cannot, it changes nothing, the claim is corrected, and the held units are released. A failed deploy gets a fix only when the code caused it: a missing secret, a permission, or an outage goes to the user with the failed step named.
  - **Then bring the merged fix up the chain in dependency order:** `$mc --target <branch>` for each open dependent branch, waiting for its checks again, and one full `verify` on the fixed merge target for units that had already merged on top. Never write to a branch while its own unit works on it. Held units start once the fix has merged, or, for a fix on an open pull request, once its branch is pushed, cut from that branch. When the fix does not land or `$mc` needs a human, they stay held and are reported.
  - **At the end,** run the checks still owed together, then `deploy-check --pr <number>` for each deploy without a final result; it stops five minutes after that merge. Check this run's own added lines with `claims record --report <file>`, and pass a checked unit's statements on in their own wording. An idea held here keeps its claim until the run ends, and a merged idea whose check failed is still marked shipped against its own pull request.
- **A dependent idea branches off the branch it depends on** (`--base <that branch>` in its brief), dispatched only after that run returned and the branch exists. Its brief says which branch it builds on and that its pull request targets it. Under `--delegate god` it is cut from the merge target, since `$god` merges and deletes the dependency's branch first.
- **Every subagent gets a lane:** the paths it owns, and every other in-flight idea's paths it must not touch. A subagent needing a file outside its lane stops and reports. A serialized dispatch gets one too.
- **Working in place dispatches one at a time** regardless of scope: it puts every run in one working tree. Say so in the report.

**Claim before the subagent starts.** Claim every idea in a wave before the wave goes out, one call per slug, under the branch name this dispatch will cut (`<type>/<kebab-summary>` from the slug, written into the brief so the subagent cuts exactly that branch): `ideas-claim.mjs <slug> <branch>`. A claim at pull-request time lets two runs build one idea (ADR 0028).

- The branch is the holder because a second run can check the remote branches to tell real work from an abandoned claim.
- **Only a first line starting `claimed:` is permission.** Any other line is a refusal: skip that idea, dispatch the rest, and report the holder and since-when. Ideas stacked on a refused one are skipped too and reported as blocked, never re-based onto the default branch. Never build a refused idea or retry under another holder.
- Only `accepted` (or a stale or already-yours `claimed`) can be claimed; the ledger enforces it.

**Dispatch, then attach the pull request to the claim.**

- **One idea, one subagent, one branch, one pull request**, never two ideas in one dispatch, independent ones least of all.
- When a subagent returns a pull request, re-claim under the same holder with it: `ideas-claim.mjs <slug> <branch> "<PR url>"`. A claim carrying a pull request never expires, so review outlasting the six-hour expiry does not free the idea.
- The brief is the ledger prompt, lane, branch, base when not the default, and the repository's absolute checkout path.
- The downstream workflow owns workspace use, verification, commits, pull request, and (under `god`) merge. Create, edit, commit, and merge nothing here.
- Record each pull request against that idea's slug.

## Step 5 — Flag what shipped

`ideas-mark.mjs <slug> shipped "<PR url>"`

- One call per idea, with that idea's own pull request. Never one run-wide URL across slugs.
- Landed means an open pull request under `task`, and a merged one under `god`. A pull request `$god` left open (conflict, red CI, queued auto-merge) is not shipped: leave the idea `accepted` and name the stop. Unlanded ideas stay `accepted` for the next run.
- Mark only ideas this run selected. Never touch the suggestions store, and never move an idea back to `proposed` or `rejected`.
- `shipped` keeps the claim as the record of which branch built it; every other mark drops the claim.

Report at the end: the downstream workflow (under `god`, the merge target and which ideas merged, queued, or stopped); the ideas selected and each one's selector; the schedule actually used, with each stacked idea's base and the reason for every serialization (overlap, stated dependency, undetermined scope, working in place); each idea's pull request; what was marked `shipped` against which pull request; and what stays `accepted` and why. Say what happened to each claim: claimed under which branch, skipped for which holder since when, dropped as stacked on a skip, or released.

## Notes

- An idea you thought of, a `proposed` one, or a `rejected` one never becomes a criterion; propose your own through `$ideate`.
- `--max` caps only the run nobody narrowed.
- A claim goes in before any code: stamped with the branch, expiring after six hours so a dead run cannot park an idea, and pinned open by a pull request.
- The brief comes from `ideas prompt`, never your own reading of the row, because it carries the human's `comment`.

## Closing turn

Release every claim this run still holds for an idea it did not ship, in the same turn as the run's last real work: `ideas-mark.mjs <slug> accepted`.

- Any mark but `shipped` drops the claim, so this is the release.
- Every exit routes here, so the release happens on the unplanned exits too; otherwise the idea sits `claimed` for six hours and every run skips it.
- Release only what did not ship. A shipped idea keeps its claim; one whose pull request opened but was not yet marked keeps its pull-request-carrying claim, which does not expire.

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
