---
name: task
description: Take a plain-language task from criteria through implementation, verification, cleanup, and an open pull request.
---

# Task to Pull Request

Inside T3 Code, run `my-command-tools section codex-t3-host` before setup. Its workspace, linking and pause rules override the steps and closing turn below. A watch or handoff pauses without `RETURN`. Resume the same run and close only once.

Take a task from a plain-language description all the way to an open pull request — feature, bug fix, update, refactor, anything. The end goal is always a pull request, and `$clean` always runs before `$pr`.

Parse leading flags; everything else is the **task criteria**.

The git plumbing runs through `my-command-tools`, whose verbs print JSON: read its fields instead of re-deriving them with `git`. If the bare call answers `command not found`, reach the helper at the device install path under the Codex home, run its `doctor` verb through that path, and report the fix it prints. Do not fall back to hand-rolled shell.

Open the first message of each step with `STEP <n>/<N>`: `<n>` copied from the
step heading as written (`1.5` stays `1.5`), `<N>` the number of step headings.
Write it once per entry, a re-entry after a correction included, and still name
the step in prose.

## Flags

- `--here` — no worktree; work on the current branch as it is.
- `--worktree <path>` — the invoking workflow already made the workspace. Work by absolute path under `<path>`; create and tear down nothing. Set by a dispatcher, not typed. Wins over `--base`; `--here` wins over it.
- `--base <branch>` — branch off `<branch>` instead of the default branch, and target the pull request at it. Ignored with `--here`.
- `--spec <dir>` — build from a spec folder the team's spec tooling wrote (e.g. `specs/001-language-preference`). Read `references/spec.md` in this skill's directory and follow it.
- `--draft` — open the pull request as a draft (passed to `$pr`). Step 3 still removes the worktree.
- `--sub` — run step 3's `$clean` + `$pr` in one fresh subagent instead of inline. On Codex, step 3 always does this, with or without the flag. Where the pair runs inline, this workflow's only subagents are step 2.6's verifier and step 3's claim checker.
- `--defer-checks` — skip step 3's claim check, because the invoking workflow checks this run's report later; the report says its claims are not checked yet. Passed by a workflow that dispatches this run and checks it later, such as `$god` and `$manage`, directly or through `$fb` and `$review`; not typed.
- `--no-verify` — skip step 2.6. The step also skips itself where there is no app or the diff serves nothing.
- `--no-implement` — skip step 2; every other step runs over the work the branch already carries. The criteria become what step 2.6's verifier should prove, and are optional (without them it infers intent from the diff and pull request body). Step 3's `hasWork` check still guards an empty branch, and step 2.6 may still commit repairs. Usually reached through `$fb --no-implement`, since verifying an existing branch needs `$fb --target`'s checkout. With `--no-verify` too the run is just `$clean` + `$pr`; say so in the report. Teardown ownership is unchanged: `$fb` owns it for `--target`, nobody for `--here`.
- `--add <list>` — weave installed workflows into this run, each with a guiding prompt. Read `references/add.md` in this skill's directory and follow it.
- `--jev` — record the judgement layer's answers at fixed points into the closing report. Record-only, default off, and off without `TYPESAFE_API_KEY`. `--dry-run` with it prints each body and destination and sends nothing. Read `references/jev.md` in this skill's directory and follow it.
- Anything not a recognized flag is part of the task criteria.

## Agent models on Codex

This applies only on Codex, where this session can call `list_agent_models`. On any other host, skip it and spawn agents as the steps say.

Where a step says an agent runs on the newest model of a family, call `list_agent_models`, keep the models whose name contains that family, and take the highest version number, comparing its parts as numbers (6.10 is newer than 6.9). Set it as the `model` on a spawn that inherits no turns, so the brief carries everything the agent needs. If the family is not listed or the spawn refuses the model, spawn without a `model`, and the agent inherits this session's. An agent with no family named inherits it too. If no agent can be spawned at all, such as at the agent depth limit, do that job in this session. The final report names the model each agent ran on, and says which ones fell back, or ran in this session, and why.

## Dispatch record

Before each dispatch record the selected model, role and reason for any fallback. Confirm the model from the spawn result or host metadata and mark it unknown if unavailable. Pass this list through pauses and inline handbacks. Never substitute self-grading or self-review when an independent agent is unavailable.

## Step 0 — Incorporate added workflows

Only with `--add`, before step 1: follow `references/add.md`.

## Step 1 — Set up the workspace

Before any tool call, put this run's steps in the todo list, ending with step 4's anchor as its own item, never folded into "open the pull request" or "tear down the worktree".

Decide where the work happens before touching code, from live `my-command-tools state` (`branch`, `defaultBranch`, `onDefaultBranch`, `worktree`, `base`), never the session's startup snapshot.

- **`--mc-worktree`:** opt into the helper-managed default even in T3.
- **Default:** a fresh worktree off the latest default branch.
  - Branch name `<type>/<kebab-summary>`, type `feat`, `fix`, `chore`, or `docs` (e.g. `fix/artifact-panel-scroll`).
  - `my-command-tools worktree begin --branch <name> --bootstrap` fetches first, creates the worktree under `.codex/worktrees/`, and reports the `path` and `base`.
  - **That `path` is this run's working root:** resolve every read, edit, commit, and `--cwd` under it as an absolute path. That is the normal mode, not a recovery. Never move the session into it; teardown is `my-command-tools worktree end --branch <branch>` from outside the path.
  - This is an explicit worktree request: create it even when the session defaults to working in place. Working in place needs `--here`.
- **`--base <branch>`:** add it to the same `worktree begin` call.
- **`--spec <dir>`:** `references/spec.md` settled the base and branch name; `stacked` passes the spec branch as `--base`.
- **`--worktree <path>`:** no `worktree begin`, no step 1.5, no step 3 teardown; the caller owns the path. Read `my-command-tools state --cwd <path>` for the branch, work by absolute path under `<path>`, and pass `--cwd <path>` to every verb that takes it.
- **`--here`:** no worktree. If `onDefaultBranch`, create a feature branch in place (`git checkout -b <type>/<kebab-summary>`) and say so.

## Step 1.5 — Bootstrap the worktree

Skip for `--here` (already bootstrapped) and `--worktree <path>` (the dispatcher did it; a second install races its lockfile). A fresh worktree has no `node_modules`, `.env`, or generated code, so bootstrap before implementing. `--bootstrap` already ran the repository's `scripts/bootstrap-worktree.sh` if it has one:

- `bootstrapped.ok: true` → done.
- `bootstrapped.ok: false` → report `bootstrapped.output` and fix that; no generic fallback.
- `bootstrapScript: null` → follow a "Worktree Setup" section in `AGENTS.md`, else the fallback below. Hardcode no repository's paths.

Generic fallback:

- **Symlink each gitignored `.env`** that exists in the main checkout to the same relative path. Never copy, read, or edit one; the user manages the values.
- **Install dependencies** at the worktree root (`pnpm install`, `npm ci`, …), as its own call.
- **Regenerate only what the task touches** (Prisma clients, GraphQL `__generated__`, route trees) with the repository's `package.json` scripts. Never symlink or copy generated code in: it reflects the wrong branch or goes stale. Docs-only tasks skip this.

"Cannot find generated module" or a missing `*.gen.ts` is environment setup, not a code bug: bootstrap, then re-typecheck.

## Step 2 — Implement the task

**`--no-implement` skips this step.** Restate the criteria in one line as what the verifier will prove (or say none were given) and go to step 2.5.

**Discovery runs as one batched pass.** Enumerate every path, pattern, and probe, then issue them as parallel read-only calls in one turn: read each file once, and pass every path to a single `git diff <base>...HEAD -- <path> <path> …`. Never join them with `&&`, `;`, or `echo` separators. End an individual read-only probe that may miss with `|| true`; never suppress a state-changing command's failure. After a compaction or hand-off, re-read the files the next edit pass will write, in one batch, before editing.

- Restate the criteria in one line, then implement.
- **Keep path context live.** Resolve paths from the latest `state` or `worktree begin` result. A path that existed and is now missing means cwd drift: re-resolve once rather than retrying the same relative command.
- **Bound long-running processes.** Start servers and watchers detached with a log file, wait with a bounded wait, then read the log for the port or failure. Never busy-spin or sleep-poll.
- For "create/initialize X", inspect the target first; X may exist and need extending.
- The work lives under the worktree path. Scratch (backups, notes, throwaway scripts) goes in a temporary directory outside the repository.
- Follow `AGENTS.md` and the surrounding code's conventions; plan non-trivial work and reproduce a bug before fixing it.
- **If the criteria are already satisfied, change nothing.** Report what you inspected and fall through to step 3's no-change check.
- **Test what you changed, as you change it:** only the tests that cover it, plus the type check where the repository has one. Check a risky change, or a bug that is hard to reproduce, as much as it needs. The one full sweep is step 3's.
- **Keep the feature map true.** When the repository has `docs/verify/features/README.md` and this change alters how a mapped feature is reached, driven, or proved, update that feature's file in this pull request. A new user-facing feature gets its own file in the same five parts, plus an index row. Step 2.6 follows the changed file in the app; when that step is skipped, mark the new steps **Not checked** in the file.
- **Commits are allowed** on this branch, never the default branch, in logical commits without asking again.
  - `my-command-tools commit --message <text> <path> [<path>...]`, one call per commit. For a multi-line message, write a file with the file-writing tool and pass `--message-file <absolute path>`; a heredoc is refused inside a worktree.
  - Paths are explicit and only yours: the verb refuses whole-tree staging and lists carried-over untracked files under `remaining`.
  - `1Password: failed to fill whole buffer` with `fatal: failed to write commit object` is an unapproved signing prompt: the commit did not happen. Retry the same commit once after the prompt is approved. Never rewrite the commit, pass `--no-gpg-sign`, or change signing configuration.
- **If the repository tracks a changelog, add an entry in its own convention**: its written guidance, then a changelog skill or command it ships, then the shape of its newest entries. Only when it states none: one bullet per user-visible change, a short bold lead and a sentence or two, at most one "because" clause, no nested lists, no internal wiring nobody sees.

## Step 2.5 — Anti-slop lint, while the code is still yours to change

The cleanup workflow only touches comments, so naming, dead-branch, and wrapper findings are fixed here, and this step may change code (ADR 0031).

1. Read the root `package.json` for a `lint:anti-slop` script, batched with this phase's other reads.
2. **Absent:** skip, and record the skip in the report and pull request description. Never add the script, a plugin, or lint config.
3. **Present:** run `pnpm lint:anti-slop` from the repository root and read every error and warning.
4. Fix findings on this run's changes, code and naming included. Leave findings on untouched lines and name them in the report.
5. Run the tests that cover the fixes, then commit them like step 2 work. A failing test means this step is not done.

The lint output is input, not a gate. A finding you leave standing (false positive, or overridden by repository convention) is reported with that reason, never silenced through config or the script.

## Step 2.6 — Verify against the running app, while the code is still yours to change

Include these requirements in every verifier brief and recheck. Use a fresh temporary directory **outside every checkout** as the working directory for all Playwright commands, including open and close. Keep .playwright-cli, traces, scripts, snapshots and logs there. Use absolute paths for inputs and shotsDir for evidence. Close the named session on every exit and remove only this round's scratch. Check git status for leftovers before the sweep. Never remove pre-existing files.

Always include every added or changed feature map file even if route matching misses it. Require an observed result for each step in order, or a `gap:` naming the file, step and reason. Missing coverage cannot earn green for affected criteria. Carry gaps through the PR and final report.

Step 2.5 asked whether the code reads well; this asks whether it works in the repository's running app. Default-on and self-skipping.

**Skip conditions — check both first, and record whichever fired:**

1. **No run contract and nothing detectable:** `bash scripts/bootstrap-worktree.sh --print-verify-contract` prints nothing usable and `package.json` has no `dev`, `start`, or `preview` script. Skip and record it in the report and pull request description. Never add a bootstrap, script, or install to make it runnable; that is `$task-bootstrap`.
2. **The diff touches nothing the app serves:** no changed file matches a `routes` glob, no `.html` page changed, and nothing else in the diff reaches a served surface. Skip and record that.

`--no-verify` skips the step outright. A changed `.html` page also keeps condition 1 from firing: a repository with no app still serves its pages.

**A changed `.html` page is served, not skipped.** Collect every `.html` file the diff adds or modifies that no `routes` glob matches and run `my-command-tools app start --static <file> --static <file> …`. It serves their deepest common directory read-only on an ephemeral `127.0.0.1` port, needs no run contract, runs beside a booted app, and prints one URL per page under `pages`. A diff of static pages alone boots nothing else; `my-command-tools app stop` stops it with the app.

**A repository with `docs/verify/features/README.md` has a feature map:** an index, plus one file per main feature that says how to reach it, drive it, and prove it works. Read the index before booting, then pick every file whose feature the change touches: match changed files against the source paths under each file's **What it is**, and changed routes against the index's **Start at** column. Boot the way the index's *Start the app* section says, with its exports in the same shell call as `my-command-tools app start`, its setup run only against services on this machine, and its cleanup run after `app stop` on every path. Give the verification agent the absolute paths of the index and the picked files, not their text; when no file matches, give it the index alone and say so in the report. Name the map files this branch added or changed, and ask it to follow each of those literally, in order. The criteria decide the verdict, and the map only says how to get there. A map step the app no longer matches comes back as a `map: <file> | <what differs>` line: when this branch caused the difference, correct the file, commit it, and have the agent follow it once more; when it did not, name it in the report and leave the file alone. Without a map nothing changes: only when the app was booted, add at most one line to the report suggesting `$task-bootstrap`.

**Otherwise:**

1. **Boot** with `my-command-tools app start` (ephemeral port, health-waited, pid recorded). Never background a dev server by hand. A diff of static pages alone skips the boot and uses `app start --static`.
2. **Sweep, then spawn once.** When `my-command-tools doctor` reports `playwright.installed`, run `my-command-tools browser sweep` before any browser starts (it closes this repository's stale `playwright-cli` daemons and nothing else). Get the round's name from `my-command-tools browser session --round 1`. Spawn the verification agent once, handing it the task criteria, the changed-file list, the run contract (or detected boot), the feature map paths picked above, the `pages` URLs from `app start --static`, the `playwright-cli` command, that session name and its close command (the round closes it before replying, on every path), and step 1's `shotsDir` (under `--here` there is none: ask `my-command-tools shots dir`). When `my-command-tools shots read` reports a baseline, pass it as one line per shot, `<absolute path> | <label> | <sentence>`, stated as **for comparison only**: the agent describes what changed in its `saw:` sentences, never copies a baseline image into this run's `shotsDir` or records one, and captures a before/after pair in this run (the before on the base branch) or omits it. `baseline: null` passes nothing. **On Codex, the verifier runs on the newest Terra.** Later rounds message the same agent against the same server. Under `--no-implement`, the criteria are intent to demonstrate; with none, say so and let it infer from the diff and pull request body.
3. **Read the verdict, not the logs:** `green`, `red`, `unverified`, or `skipped`, plus a driver tier, an `exercised` line, an evidence path, saved screenshots, one `saw:` line per shot (`<file> | <label> | <sentence>`), `gap:` lines, and `map:` lines. A shot that contradicts the criteria makes it `red`. Shots on a `playwright` or `http` tier with no `saw:` lines means it has not looked at its evidence: message it back. **The `http` tier photographs its exchanges, not the app:** it writes every exchange it ran into an evidence HTML page in the `shotsDir`, screenshots that page with the device's `playwright-cli`, and reads each image back like a browser shot; it runs the contract's `api.suite` when one is declared, and with no `playwright-cli` it records a `gap:` and saves no image. **A `green` on the browser tier comes with one short video of the whole feature.** Tell the verifier to run `my-command-tools section clean-pass` once the round is green and follow it. It records nothing before that, then plays one scripted pass from the starting route to the final result and saves it as `clean-pass.webm` in the `shotsDir`. `$pr` publishes only that file, from a run recorded as `green`. The reply names it on a `recording:` line or carries a `gap:` line saying no video was recorded and why. When it has neither and the file is not there, add `--gap "No video of the clean pass was recorded."` to `shots record`. This never changes the verdict and never costs a round.
4. **Repair here;** the verifier never edits code. Fix, run the tests that cover the fix, commit, then message it to re-check with that round's name from `my-command-tools browser session --round <n>`. One session per round, closed by that round.
5. **At most 12 rounds.** Only `red` earns another, apart from the one round that follows a corrected map file.
6. **`my-command-tools app stop` on every exit path**, including refusals and early stops. A run stops only what `app start` recorded, never by process name. Never close every browser session on the device; it would take a browser a person is driving.

**`green` means the criteria are demonstrably true in the running app.** A verifier that cannot name the route, the interaction, and the observed result reports `unverified`; a `green` without `exercised`, or on a `playwright`/image-saving `http` round without read-back screenshots, is not green.

**The verdict is advisory.** Green or red, step 3 runs and the pull request opens with the verdict and round count in its description. Nothing here blocks a merge.

Repository-wide smoke scenarios are off by default; persisted browser specs are out of scope, and the verifier's specs and logs are scratch. Screenshots land in `shotsDir` under `~/.my-command/shots/<repo>/<branch>/`, outside the workspace. When the loop ends, whatever the verdict, save every round's verification reply, in round order and with its `saw:` and `gap:` lines unchanged, to a file, and run `my-command-tools shots record --tier <tier> --verdict <verdict> --rounds <n> --saw-file <that file>`, plus `--dir <path>` when the screenshots landed outside `shotsDir`. Do not retype the lines as `--shot` flags; lines go missing when a long round is retyped. `$pr` publishes screenshots only from that record: for a browser tier, or `http` with at least one line. `<view>-before.png` and `<view>-after.png` become one before/after row. **Every screenshot gets a label and a sentence before anything is published.** While any image in the run has no line, `shots record` refuses, writes nothing, and lists each such image by absolute path under `undescribed`. Open each listed image at that path in the shots folder (never on the PR), look at it, and write `--shot "<file> | <label> | <sentence>"` from what it shows: a few words that name the view, and one sentence on what it proves, or a sentence that says it proves nothing. Then record again.

## Step 3 — Sweep, clean, then pull request

First confirm there is something to ship: `my-command-tools state`, with `--base <ref>` when this run did not branch off the default (the `--base` used, or under `--here` the commit the branch started at).

- **`hasWork: false`** (no `commits` since the base and no `changes.tracked`; untracked strays do not count): run neither `$clean` nor `$pr` and do not push. Go to the claim check (2) and teardown (3), then say the criteria were already satisfied, what established that, and that no pull request was opened. Under `--here`, leave any older unpushed commits alone and mention them.
- **`hasWork: true`:** carry on.

**The one full sweep.** Run `my-command-tools verify` (the repository's own gates) over the committed work, and report which gates ran and the commit they passed on. `pass: false` means not done: fix it, run the tests that cover the fix, commit, and start a new sweep.

- **Wait with one call, never by polling:** start it with `--background`, then send the `my-command-tools verify --wait <verdict>` command it reports under `wait.blocking` as a foreground shell call with a 600-second timeout. It blocks until the gates finish and prints that run's whole report. Do not read the report while the run is going; it is written at exit.
- **Reuse a passing sweep while the code it ran on is unchanged.** Comment-only edits from `$clean` do not call for another before the pull request.
- **Skip it when the branch already has an open pull request whose checks run the repository's tests** (`my-command-tools prs view`). That is the `$fb` case after a review or a red check: the targeted tests are enough and CI does the full run. Where no CI runs the tests, run one full sweep after the last fix.

Run `$clean` then `$pr` on this branch. `--sub` changes only where:

- **Default:** both inline in this session, one after the other.
- **`--sub`:** one subagent (the finisher agent where installed) runs both, never one each (shared context lets `$pr` see what `$clean` touched). The prompt holds only the branch, worktree path, and any `--draft`.
- **On Codex:** always as under `--sub`, and **the finisher runs on the newest Luna.** No finisher agent is installed there, so its brief also says to run `$clean`, commit its edits, then run `$pr` with the options in 1; to implement and review nothing; to leave the worktree in place; and to report the commits, the pull request URL, and anything it could not do. Since it sees none of this session, the brief also carries what the pull request description needs: the criteria and what changed, step 2.5's lint result or skip, step 2.6's verdict with its tier and round count or its skip reason, the gates that ran and the commit they passed on, and the file step 2.6 recorded the verifier's replies from, when there is one.

A step 0 workflow scheduled here runs in the same place as the pair.

1. **Clean, then pull request.** Run `$clean` and commit any edits it makes, then `$pr`, passing `--draft` if given, `--spec <dir>` for a spec run, `--base <branch>` whenever this run branched off something other than the default (the `--base` given, or the spec branch under `stacked`), and any title or context the user supplied. Under `--sub`, tell the subagent not to tear down the worktree. **When the criteria ask for something between the two,** such as a check that has to pass on the cleaned code, run the pair inline even under `--sub`. Do it once `$clean`'s edits are committed, and run `$pr` only when it passes. A fix it needs is step 2 work: commit it, sweep again, and repeat it. Do it again before any later `$pr` in this run. On Codex, keep the finisher for this too: it runs `$clean` and returns, this session does the check, and a message to the same finisher starts `$pr`.
2. **Check the report's claims,** unless `--defer-checks` was given, after `$pr` returns or on the no-change path. Write the draft closing report to a file, run `my-command-tools claims record --report <that file>`, and hand the `brief` it prints, word for word, to one fresh read-only subagent (the grader agent where installed) that did not write, prepare, or review the change. For each unsupported claim, run the check that settles it, take the claim out, or reword it to what the record shows. One round only. Then delete the folder with `my-command-tools claims end --dir <folder>`. The report says how many claims were checked and corrected. **When the check cannot run,** it says the claims were not checked, and why: no subagent, or a missing or unusable run record. Pass any evidence gaps through to the report. Never grade your own work or treat agent summaries as proof. The independent grader inherits the session model. When the check shows the code is wrong, fix it here once, because the pull request is still open: fix it on this branch, run the tests that cover it, commit, run `$pr` again, and report what was wrong and what fixed it. If it is still wrong, say so and leave the pull request open.
3. **Teardown,** after `$pr` returns or straight away on the no-change path. `worktree begin` made the worktree, so `my-command-tools worktree end --branch <branch>` removes it, run from outside its `path`. Remove it even for a draft pull request. Skip teardown for borrowed and T3-owned paths, for `--here` and for `--worktree <path>` (the caller's), and report the path as still standing.
   - **On the no-change path** the new branch was never pushed, so `worktree end` refuses it, and pushing an empty branch helps nobody. When `state` reports `hasWork: false` and `git status --porcelain` prints nothing, run `my-command-tools worktree end --branch <branch> --force`, then `my-command-tools cleanup --branch <branch> --keep-remote`, each in its own call. When this run branched off something other than the default, pass that branch as `--base` to `state` and to `cleanup`. Any commit or changed file, untracked ones included: leave the worktree and report its path.
   - `worktree end` checks that `HEAD` matches `origin/<branch>` and stops the processes rooted in the worktree first. If it refuses an unpushed `HEAD`, push and re-run. If it refuses uncommitted changes, commit and push the ones that belong to this work and re-run; otherwise leave the worktree and report its path and the files. After either push, run `my-command-tools evidence <branch>` before the re-run. Outside the case above never `--force`. If another live session holds the worktree, stop and report the path as left in place.

## Step 4 — Close the run in a text-only turn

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

Include criteria, commits, gate results and SHA, lint, verification tier, rounds, verdict or skip reason, evidence, exercised steps, map files and all gaps, PR, claims and checkout disposition. Hand every agent role, actual model and fallback reason to the caller even with deferred checks.

Here the run is not over when the pull request opens or the worktree goes. Lead with what shipped, the branch, and the pull request, or what stopped the run. Under `--sub` the subagent's report is not this turn. Close even if the anchor was lost to a compaction.

## Notes

- Never implement or commit on the default branch.
- If the criteria are too vague to act on, ask one focused question before making a worktree.
- Validation limitations do not stop pull request creation when useful in-scope recovery is exhausted; document them in the pull request. Never force-remove dirty or unpushed work.
- Issue a command that may need approval (`git fetch`, `git config`, branch checkout, pull, remote-branch inspection, local branch deletion) as its own shell call, never inside an `&&` chain. Put status output, pipes, and follow-up verification in separate read-only calls.
- A classifier refusal is not evidence that repository protections should be weakened. Retry only the smallest exact command, never an allowlisted pattern or a permission change. A probe naming a `.env` file is refused because of the file: never work around it; ask the user to run the command themselves.
- Where more than one GitHub account is logged in, `gh`'s GraphQL-backed writes answer `must be a collaborator` when the active account does not own the remote. That is the wrong identity: `my-command-tools pr` resolves it itself, and `my-command-tools identity --select` selects the owner for any other `gh` write. Never wrap a command in a `GH_TOKEN="$(gh auth token --user …)"` assignment.
- Completion means the pull request exists and any dedicated worktree is removed. Report the branch up front and the pull request at the end, or why none was opened.
