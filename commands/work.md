---
description: Build the ideas a human accepted — select them by slug or by area from the hosted ideas ledger, claim each one before any code is written, dispatch one /my-command:task (or /my-command:god) per idea in waves that cannot collide, and mark each shipped idea against its own PR
argument-hint: "[--idea|-i <slug>[,<slug>...]] [--area|-A <area>[,<area>...]] [--repo <slug>] [--max <n>] [--delegate|-D task|god] [--into <branch>] [--dry-run|-n] [--here|-h] [--base <branch>] [--draft|-d] [--add|-a <list>] [extra context]"
---

Build the ideas a human signed off on. [ideate](ideate.md) proposes, a human accepts, and this command turns each accepted idea into its own downstream run, branch, and PR, claiming it in the ledger first so no second run builds it. The downstream command is `/my-command:task`, or `/my-command:god` under `--delegate god`, which also merges.

This command owns the ideas ledger and never reads a suggestion; [improve](improve.md) owns the suggestions store (ADR 0028).

Your input is the text in the `<command-args>` block above. Parse leading flags off the front; anything left over is extra context that narrows how the selected ideas are built and never adds work.

**The accepted ideas are the criteria.** Add no improvement of your own, and never act on a `proposed` or `rejected` idea. Each idea gets its own subagent, branch, and PR; ideas whose file scopes do not overlap run concurrently.

<!-- include-block: shared/step-marker.md -->
**Open the first message of each step with `STEP <n>/<N>`.** Copy `<n>` from the `## Step` heading as written (`1.5` stays `1.5`, and `0` stays `0`). `<N>` is the number of `## Step` headings in this command. A command with no `## Step` headings writes no marker.
Every step you enter gets its marker, a fractional one such as `2.5` included. Write it once per entry, including a re-entry after a correction, and still name the step in prose.
<!-- /include-block -->

Inside T3 Code (this session can call `mcp__t3-code__*` tools), run `my-command-tools section t3-host` before the first step and follow it alongside this command.

## Flags

**Selection.** Both selectors together select the union, deduplicated; the report says which selector brought in each slug.

- `--idea <slug>[,<slug>...]` / `-i <slug>` — the named ideas (slugs, never titles). Each must be on the ledger and available, or the run stops (Step 2).
- `--area <area>[,<area>...]` / `-A <area>` — every available idea in those areas: the seeded `ui-ux`, `infrastructure`, `code-quality`, `services`, `commands`, any area an `/my-command:ideate` run invented, and `Unfiled` for rows with no area. Filter here against one unnarrowed read; never loop the CLI per area.
- **No selector:** every available idea for the repo, capped by `--max`.

**Scope.**

- `--repo <slug>` — the repo filter, defaulting to the `git remote get-url origin` slug. Never a checkout path; the ledger is shared across machines.
- `--max <n>` — default 5, applied only with no selector. Over the cap, stop and report the available count, the per-area breakdown, and that `--area`, `--idea`, or `--max` narrows it. A named selection is never capped.
- `--dry-run` / `-n` — report the selection, scopes, dependencies, downstream command, and schedule, then stop: no claim, subagent, branch, PR, or mark.

**Downstream.**

- `--delegate <command>` / `-D <command>` — `task` (default; stops at an open PR) or `god` (merges into the merge target without asking). `god` must be typed, never inherited; announce that the run will merge and how many ideas.
- `--into <branch>` — the merge target forwarded to each `/my-command:god`; dropped and reported under `task`. Without it `/my-command:god` uses the default branch. It is never the cut point (`--base` is).
- Other downstream flags (`--here`/`-h`, `--base <branch>`, `--draft`/`-d`, `--add`/`-a <list>`, and any in `/my-command:task`'s or `/my-command:god`'s Flags section) pass straight through. `--here` forces serial dispatch. **`--draft` with `--delegate god` is a stop:** `/my-command:god` rejects drafts; suggest the default delegate with `-d`.
- Anything else is extra context.

## Step 1 — Resolve the ledger and the claude-proxy checkout

### The ledger is hosted, and there is no local fallback

The ledger sits behind claude-proxy's `operator` Worker. A device that cannot reach it does no ideas work; a local copy would be a divergent private ledger (claude-proxy ADR 0006).

- `IDEAS_TOKEN` (required; `CONCEPTS_TOKEN` accepted) and `IDEAS_URL` (required; `CONCEPTS_URL` accepted), since ideas and concepts share one Worker.
- Probe with `printenv IDEAS_URL || true`, then `printenv CONCEPTS_URL || true`. **Never `printenv` a token**; check only that one is set.
- Neither address or neither token: stop, name both variables, and say they must be exported in the shell environment, e.g. in `~/.zshrc`:

  ```sh
  export IDEAS_URL="https://<your-operator-worker>"
  export IDEAS_TOKEN="<the operator token>"
  ```

  Never search for an `ideas.json` or fall back to `docs/ideas.md` or `~/.claude/ideas/`.

### The CLI runs out of the claude-proxy checkout

The `ideas` CLI lives in claude-proxy, which is an _optional_ dependency here: if the checkout does not resolve, use the MCP tools below.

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

The `ideas` verbs take no `LOG_DIR` (that belongs to `suggestions`). The same operations exist as MCP tools against the same rows: `ideas_list` (`available: true` for the buildable set), `ideas_claim`, and `ideas_mark`, needing no checkout. MCP survives a failed checkout resolution; a missing `IDEAS_URL`/`IDEAS_TOKEN` is still a stop.

## Step 2 — Select the ideas

<!-- include-block: shared/batched-discovery.md -->
### Discovery runs as one batched pass

This is a step of the workflow, not a habit to recall. Run it whenever a phase of this command has to look at more than one file.

1. **Enumerate every path, pattern, and probe, then send them as parallel calls in one turn.** Read each file once, and pass every path to a single `git diff <base>...HEAD -- <path> <path> …`. `PreToolUse` gates refuse the serial, re-read, and per-item shapes and explain why when they do.
2. **Re-establish the read-before-write precondition after a compaction.** `Edit` and `Write` reject a file this *session* has not read. Inherited context, a continuation summary, and shell output do not satisfy that precondition, even though the summary reads as though they do. So after any compaction boundary, session continuation, or hand-off into this command, treat the precondition as unmet: enumerate the files the next edit pass will write, `Read` them in one batch (a targeted `offset`/`limit` slice counts), and edit only once that batch returns. Re-running the rejected `Edit` cannot clear the error — the batched `Read` is the fix, and doing it for the whole pass at once is what stops the same rejection repeating file after file.
<!-- /include-block -->

Read the ideas that are signed off and free to build, once, unnarrowed by area:

```sh
~/.claude/my-command/hooks/ideas-read.mjs --available --repo <slug>
```

<!-- include-block: shared/store-hooks.md -->
### Reach the hosted ideas ledger through the ideas hooks

**Every read, claim, and mark against the hosted ideas ledger goes through a hook in `~/.claude/my-command/hooks/`**, never through an inlined `node -e` block. The hooks are installed beside the workflow gates and **allowlisted by name**, so each call runs without an approval round-trip; an inlined block is not allowlisted and costs one. On a device with `CLAUDE_CONFIG_DIR` set, they sit under that directory's `my-command/hooks/` instead — `my-command-tools doctor` reports where. The hosted **concept** store is a separate address reached through `my-command-tools concepts`, not through these.

- `ideas-read.mjs [--available] [--repo <owner/name>] [--area <area>] [--status <a,b>]` — read the ledger.
- `ideas-add.mjs <path-to-json>` — record proposals from a JSON array in a file.
- `ideas-claim.mjs <slug> <holder> [pr-url]` — take an idea.
- `ideas-mark.mjs <slug> <status> [note]` — set an idea's status.

**Never pass a token to one of these, and never print one.** Each hook reads `IDEAS_URL`/`IDEAS_TOKEN` — falling back to `CONCEPTS_URL`/`CONCEPTS_TOKEN`, since ideas and concepts sit behind one Worker — from `process.env` inside its own process. A token on a command line reaches the transcript and the shell history; `printenv CONCEPTS_TOKEN` and `printenv IDEAS_TOKEN` are never run.

**Read the first line of the output, and only the first line, as the outcome.** Every hook prints at most one status line and always **exits 0**, so the exit status says nothing — `read:`, `added:`, `claimed:`, `marked:` are the successes, and a line beginning `not ` carries the cause after the colon: which variable was unset, the HTTP status with its short reason, or the network error. `ideas-read.mjs` and `ideas-add.mjs` print their JSON on the lines after that one, on success only.

**An unreachable ledger is a stated skip, never a stop** — except where the command says otherwise. The call is lost and nothing else: the run continues and says in one short line why, naming the cause the hook gave it. Each hook already retries once on a network error or a 5xx, replaying the identical request, so **never recover by re-running a whole command**.
<!-- /include-block -->

- **A `not read:` result is a stop here**, overriding the stated-skip rule: report the cause the hook named.
- `<slug>` is the remote slug or `--repo`, never a path.
- `--available` returns `accepted` plus ideas whose claim expired. Every such row was once `accepted`, so the sign-off rule holds, and an idea a dead run was holding comes back. Do not replace it with `-s accepted` (strands those) or `-s accepted,claimed` (takes live claims).
- Read nothing else: not `proposed`, `rejected`, `shipped`, or a live `claimed`. `--idea` selects from the available set; it admits nothing into it.
- Never pass `--area` to the read: it matches one area, cannot express `Unfiled`, and cannot tell an empty area from a misspelled one.

### Selecting against what the read returned

The read has no `--slug` filter, so select here:

- **No selector:** every row, then apply `--max` (stop if over, with the per-area breakdown, `Unfiled` counted separately).
- **`--idea`:** the row whose slug matches exactly as written; a near-miss is a miss.
- **`--area`:** rows whose area is listed; `Unfiled` matches rows with no area.
- **Both:** the union, deduplicated by slug.

### A named slug that does not resolve is a stop

Report the slug and its actual state, and stop on the first one, before dispatching anything:

- **Not on the ledger:** unknown; list the repo's available slugs.
- **Not available:** name the status. `proposed` needs a sign-off on the dashboard's Advice page; `rejected` is not overturned here; `shipped` already landed (its PR is in the note).
- **`claimed` by a live holder:** a skip, not a stop. Name the holder and since-when; never build it or work around the holder.

### An area that does not exist is a stop

A misspelled area selects nothing and looks like an empty one. Decide existence against the areas present on the ledger for this repo (`Unfiled` exists whenever an area-less row does). On a stop, list every existing area with its available count. An existing area with nothing available is not a stop: say so and carry on.

An empty selection overall is ordinary: say so and stop.

## Step 3 — Compose each idea's brief

One idea is one criterion group; never group ideas because they share a repo, a file, or a theme.

### Take the brief from the ledger

```sh
pnpm --silent --filter @agent-proxy/claude-server ideas prompt --slug <slug>
```

It assembles the title, rationale, citations, claim lines, and the human's `comment` verbatim as build criteria that override the rationale.

- Pass the prompt through as the brief's body, unparaphrased and unreordered.
- An idea is a proposal, not a spec: pass named mechanisms through and say what is undetermined rather than designing it.
- State that the criterion is idea-sourced, backed by the recorded sign-off, and covers this idea alone.

This command adds the lane and base branch (Step 4), the repo, and its absolute checkout path.

### Record file scope and stated dependencies

- **File scope:** paths the idea creates or changes, as concretely as it supports (files, a directory or glob, or *undetermined*), from its rationale, evidence, and a read of the repo. An undetermined scope is the widest there is: it conflicts with everything in its repo.
- **Stated dependencies:** another selected idea whose output (design tokens, a control primitive, a shared component, an API or CLI surface, a config key) this idea's own rationale says it consumes. Inferred dependencies do not count.

Ideas in different repos never conflict.

**`--dry-run` stops here**, reporting the slugs and their selectors, scopes, dependencies, and the schedule Step 4 would use (concurrent, waiting, and each stacked idea's base). It claims nothing.

## Step 4 — Schedule, claim, and dispatch

One subagent per idea, `subagent_type: "mycommand-delegate"`, running the resolved downstream command with that idea's brief and the pass-through flags as given:

```
/my-command:task --worktree <path> <pass-through flags> <the composed brief for this idea>
Work through absolute paths under that worktree. Do not create a worktree and do not call EnterWorktree.
```

Under `--delegate god` it is `/my-command:god` with the run's `--into` added. `/my-command:god` runs `/my-command:task` and adds the merge, so every rule below holds under both.

<!-- include-block: shared/dispatch-worktree.md -->
### Make the workspace here, before the subagent exists

**A dispatched unit must never be the thing that creates or enters its own worktree.** Make it at the dispatch site, one `my-command-tools worktree begin --branch <name> --bootstrap` per unit, and hand the `path` it prints to that unit as `--worktree <path>`.

The reason is the shape of a wave rather than any one agent's judgement. Siblings go out in the same turn and run concurrently, so a lesson one of them learns is unreachable to the other four — they are already past the point where it would have helped. A note in the repo's own conventions has the same problem from the other side: the unit reads it only once it has been dispatched, with the repo root as its working directory, which is precisely the state in which the worktree call it is about to make cannot succeed. Every sibling in a wave hits the same refusal at the same step, so the fix belongs to the fan-out, not to any one agent (ADR 0023).

So the dispatch site does the work rather than handing out advice. Concretely, for every unit:

- Run `worktree begin` **here**, in this turn's setup, before composing the prompt. Its `path` is what makes the handover possible at all — a unit cannot be told about a directory that does not exist yet.
- Put `--worktree <path>` in the invocation, with the path copied byte for byte from that `path` field.
- Add the line **`Work through absolute paths under that worktree. Do not create a worktree and do not call EnterWorktree.`** to the unit's prompt. A subagent's working directory is the repo root, so an absolute path is the only form that resolves for it either way.
- Keep teardown here too. The unit that did not make the worktree does not remove it; collect the wave first, then end each branch's worktree from this session.

A unit dispatched **without** `--worktree` sets its own workspace up — this is a handover, not a new precondition on the delegate.
<!-- /include-block -->

### Deciding whether two ideas conflict

Only two things make one idea wait:

1. **Overlapping file scopes in the same repo:** the same file, or one's glob or directory containing the other's paths. Undetermined overlaps everything in its repo.
2. **A stated dependency:** the consumer waits even with no shared file.

Same repo, related-sounding, or same `/my-command:ideate` run is not a conflict. Never schedule on a clean trial merge: a stacked idea merges cleanly and then references something absent from its base. When unclear, serialize.

### Scheduling

- **Waves:** ideas that conflict with nothing else in the wave or still unfinished go out in one turn, one `Agent` call each. Read every result before the next wave; a failure informs the next wave and never abandons running ones.
- **A dependent idea branches off the branch it depends on** (`--base <that branch>` in its brief), dispatched only after that run returned and the branch exists. Its brief says which branch it builds on and that its PR targets it. Under `--delegate god` it is cut from the merge target, since `/my-command:god` merges and deletes the dependency's branch first.
- **Every subagent gets a lane:** the paths it owns, and every other in-flight idea's paths it must not touch. A subagent needing a file outside its lane stops and reports. A serialized dispatch gets one too.
- **`--here` dispatches one at a time** regardless of scope: it puts every run in one working tree. Say so in the report.

### Claim before the subagent starts

Claim every idea in a wave before the wave goes out, one call per slug, under the branch name this dispatch will cut (`<type>/<kebab-summary>` from the slug, written into the brief so the subagent cuts exactly that branch). A claim at PR time lets two runs build one idea (ADR 0028).

```sh
~/.claude/my-command/hooks/ideas-claim.mjs <slug> <branch>
```

- The branch is the holder because a second run can check `git branch -r` to tell real work from an abandoned claim.
- **Only a first line starting `claimed:` is permission.** The hook always exits 0, so ignore the exit status. Any other line is a refusal: skip that idea, dispatch the rest, and report the holder and since-when. Ideas stacked on a refused one are skipped too and reported as blocked, never re-based onto `main`. Never build a refused idea or retry under another holder.
- Only `accepted` (or a stale or already-yours `claimed`) can be claimed; the ledger enforces it.

### Dispatch, then attach the PR to the claim

- **One idea, one subagent, one branch, one PR**, never two ideas in one dispatch, independent ones least of all.
- When a subagent returns a PR, re-claim under the same holder with it. A claim carrying a PR never expires, so review outlasting the six-hour expiry does not free the idea:

  ```sh
  ~/.claude/my-command/hooks/ideas-claim.mjs <slug> <branch> "<PR url>"
  ```

- Name the repo's absolute checkout path in each brief and tell the downstream command to run there.
- The brief is the ledger prompt, lane, branch, and base when not the default; the definition carries the rest.
- The downstream command owns workspace, verification, commits, PR, and (under `god`) merge. Create, edit, commit, and merge nothing here.
- Record each PR against that idea's slug.

## Step 5 — Flag what shipped

```sh
~/.claude/my-command/hooks/ideas-mark.mjs <slug> shipped "<PR url>"
```

- One call per idea, with that idea's own PR. Never one run-wide URL across slugs.
- Landed means an open PR under `task`, and a merged PR under `god`. A PR `/my-command:god` left open (conflict, red CI, queued auto-merge) is not shipped: leave the idea `accepted` and name the stop. Unlanded ideas stay `accepted` for the next run.
- Mark only ideas this run selected. Never touch the suggestions store, and never move an idea back to `proposed` or `rejected`.
- `shipped` keeps the claim as the record of which branch built it; every other mark drops the claim.

Report at the end: the downstream command (under `god`, the merge target and which ideas merged, queued, or stopped); the ideas selected and each one's selector; the schedule actually used, with each stacked idea's base and the reason for every serialization (overlap, stated dependency, undetermined scope, `--here`); each idea's PR; what was marked `shipped` against which PR; and what stays `accepted` and why. Say what happened to each claim: claimed under which branch, skipped for which holder since when, dropped as stacked on a skip, or released. <!-- include: shared/text-only-turn.md -->Deliver that report in this run's **closing turn** — the terminal step below — rather than alongside the tool call that precedes it.<!-- /include -->

## Notes

- An idea you thought of, a `proposed` one, or a `rejected` one never becomes a criterion; propose your own through [ideate](ideate.md).
- `--max` caps only the run nobody narrowed.
- A claim goes in before any code: stamped with the branch, expiring after six hours so a dead run cannot park an idea, and pinned open by a PR.
- The brief comes from `ideas prompt`, never your own reading of the row, because it carries the human's `comment`.

## Close the run in a text-only turn

Release every claim this run still holds for an idea it did not ship, in the same turn as the run's last real work:

```sh
~/.claude/my-command/hooks/ideas-mark.mjs <slug> accepted
```

- Any mark but `shipped` drops the claim, so this is the release.
- Every exit routes here, so the release happens on the unplanned exits too; otherwise the idea sits `claimed` for six hours and every `/my-command:work` skips it.
- Release only what did not ship. A shipped idea keeps its claim; one whose PR opened but was not yet marked keeps its PR-carrying claim, which does not expire.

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
