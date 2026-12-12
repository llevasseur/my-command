---
description: Create or update a PR for the current branch with a concise bulleted description, written directly to GitHub
argument-hint: "[--draft|-d] [--base <branch>] [--spec <dir>] [optional title or extra context]"
allowed-tools: Bash(git:*), Bash(gh:*), Bash(my-command-tools:*), Bash(wc:*), Bash(grep:*), Write, Skill, ExitWorktree
---

You have explicit permission to write the PR description directly to GitHub.

<!-- include-block: shared/step-marker.md -->
**Open the first message of each step with `STEP <n>/<N>`.** Copy `<n>` from the `## Step` heading as written (`1.5` stays `1.5`, and `0` stays `0`). `<N>` is the number of `## Step` headings in this command. A command with no `## Step` headings writes no marker.
Every step you enter gets its marker, a fractional one such as `2.5` included. Write it once per entry, including a re-entry after a correction, and still name the step in prose.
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

Parse these off the front of the `<command-args>` block above; everything else is the title/extra context.

- `--draft` / `-d` — mark the PR as a draft. Default is **not** draft.
- `--base <branch>` — the branch the PR targets, passed to `my-command-tools pr`. Default is the repo's default branch. `/my-command:task` passes the spec branch here when the repo's workflow contract stacks implementation on its spec.
- `--spec <dir>` — the spec folder this branch implements. Step 3 adds a `## Spec` section for it.

## Step 1 — Read the state

Read the state: `my-command-tools state`. If `onDefaultBranch` is true, stop and tell me to switch to a feature branch first. Note `worktree` — step 5 needs it.

## Step 2 — Review what changed

Review what changed so the description is accurate. The same `state` output carries `commits` (subject lines since the base) and `diffStat` (per-file added/deleted); pull the actual diff only if those leave you guessing.

## Step 3 — Write the body

Write the PR description — what changed and why, grouped logically. No filler, no "this PR does X" preamble. Lead with the most important changes. Write it with the `Write` tool to `$CLAUDE_JOB_DIR/tmp/pr-body.md`, or any absolute path outside the repo.

**With `--spec <dir>`, add a `## Spec` section** of at most two bullets, whatever shape the repo uses otherwise: a link to `<dir>/spec.md`, and the `tasks.md` progress `my-command-tools workflow --spec <dir>` reports as `tasks.done` of `tasks.done + tasks.open`. The spec is what a reviewer checks the diff against, so it earns its place where compliance notes do not.

<!-- include-block: shared/pr-body-shape.md -->
### The shape

**The repo's own convention decides the shape.** Look for it in this order and follow the first source that states one:

1. **Written guidance:** `CLAUDE.md`, `AGENTS.md`, or `CONTRIBUTING.md` on how PR descriptions are written.
2. **A template, skill, or command the repo ships:** `.github/pull_request_template.md`, `.github/PULL_REQUEST_TEMPLATE/`, or a PR skill or command under `.claude/` or `.agents/`. Fill its sections; do not replace them.
3. **Recent PR bodies:** `gh pr list --state merged --limit 5 --json body`. Match their sections, headers, and length.

**Only when the repo states none, use this shape:**

- **Bullets only.** A line that is neither a `-` bullet nor a `##` header does not belong in the body. There is no lead-in sentence under a header, no closing summary, no connective prose between sections.
- **The first line is a header, never prose.** A body that opens with a sentence has already started explaining itself.
- **One idea per bullet, one to two sentences.** A bullet that reads as a paragraph is carrying two ideas: split it, or cut the half the reviewer will not act on.
- **Headers only when the bullets need grouping.** Sentence case, a few words each. A body with more headers than a reviewer can hold is an outline of the author's week, not a map of the diff.

**Size is measured for you.** `my-command-tools pr` counts the body it publishes and returns `bodyWarnings` when it runs long or carries no bullet. Read a warning as a cut to make, then update the PR.

**Whatever the shape, the body is for the reviewer, and it is not a record of the author's work.** Requirement-by-requirement compliance notes, verification and gate output, docs inventories, and "what I checked" material each earn **one terse bullet or none**. Any section that exists to prove the task was done belongs in the run's closing turn, where the person who asked for the work is reading — not in the PR, where a reviewer is deciding whether the diff is right.

**The test for any line: would a reviewer who never saw the request act differently for having read it?** If not, it is not a shorter bullet — it is a deleted one.
<!-- /include-block -->

### Cut the slop before publishing

Once the body file exists, run the **`unslop` skill** over it with the `Skill` tool, then apply what it returns to the file. This is a required pass, not a polish step you may decide the draft did not need.

- **`unslop` is a skill, not a slash command.** It does not appear in a `ls ~/.claude/commands/` listing, and its absence from that listing is not evidence it is unavailable. Invoke it with the `Skill` tool and read the result.
- **It is device-local at `~/.claude/skills/unslop`, not shipped in this repo's `skills/` directory**, so this step is conditional: if it is genuinely not installed there, skip it and **say so in the report**. Never substitute a hand-rolled rewrite and call it the pass.

### Count before you publish

Run this over the body file immediately before the `my-command-tools pr` call, and **state the four numbers in the run's report**. A rule that is checked survives; a rule that is only stated does not.

```sh
BODY="/absolute/path/to/pr-body.md"                          # the file you just wrote
wc -w < "$BODY"                                              # bodyWarnings flags > 400, > 600
grep -o '—' "$BODY" | wc -l                                  # em dashes
grep -o '\*\*[^*]*\*\*' "$BODY" | wc -l                      # bold runs
grep -cvE '^\s*($|[-*] |#{1,6} |```|\|)' "$BODY" || true     # non-bullet, non-header lines
```

**Assign `BODY` in the same call as the counts** — shell state does not survive between calls, so a block that inherits the variable from an earlier one counts nothing and says so in four confusing ways. The two `grep -o … | wc -l` forms count occurrences rather than matching lines, which `grep -c` cannot do even with `-o`; and the last grep takes `|| true` because a compliant body makes it print `0` and exit 1, which is the one outcome the step is aiming for.

A non-zero last count names lines the shape above says do not belong: go back and cut them rather than reporting the number and publishing anyway.

## Step 4 — Publish the PR

Publish it — hand the path over:

```
my-command-tools pr --title "<title>" --body-file <absolute path> [--draft] [--base <branch>] [--retitle]
```

**`--body-file` is the form**; a `PreToolUse` gate refuses `--body -` and a heredoc, and explains why when it does. One call does all the rest: pushes the branch, finds the branch's open PR if it has one, and either creates or edits accordingly. It reports `action` (`created`/`updated`), `number`, and `url`, plus `bodyWarnings` when the body it was handed is over budget or carries no bullets at all — a warning, never a refusal, and a signal to cut before the reviewer sees it.

- Derive the title from the branch/commits unless I provided one in the arguments. On an **existing** PR the title is left alone unless you pass `--retitle` — add it only if the current title is clearly stale or I gave one.
- **A browser-verified branch shows its screenshots on the PR, whether or not the repo is public, and so does an API-only branch whose `http` evidence was read back.** The verb finds the screenshots `/my-command:verify` captured for this branch, and publishes them when the `verdict.json` recorded beside them says a **browser** tier took them, or says `http` and carries at least one `saw:` read-back: a `## Screenshots` section where every image sits in a markdown table cell, even a lone one, as a bold label, the image, then one sentence on what it proves; before/after pairs share a row per view, the rest fill a two-column grid, and the comment closes with "What these shots do not prove". It reports `screenshots` with the count, tier, verdict, and `via`. **The gate is the recorded tier, not the diff or the verdict.** The labels, sentences, and gaps are the verifier's own read-back as `shots record --shot` and `--gap` stored them, never written here: a shot **no** record ever described is published as unlabelled and named in `shotsWarning`, and the fix is to record the verifier's `saw:` line for it, not to invent one. A branch verified more than once has a verdict file per run, and the verb publishes the latest run's shots only: when an earlier run's screenshot comment is already on the PR, the new comment links it as "Earlier captures: <url>" and `screenshots` reports it as `earlier`, rather than re-uploading those images. Every run is merged into one comment only when no earlier comment exists, and there an earlier run's label still describes its own shots, so unlabelled means nobody ever read that image back. The caption says the images were *captured and inspected*, which is what the browser tier means; on `http` it opens by saying they were rendered from recorded HTTP exchanges and were not loaded in a browser. <!-- include: shared/http-tier-evidence.md -->**The `http` tier photographs its exchanges, not the app.** It writes every HTTP exchange it ran (method, URL, status, key headers, body, and each assertion with pass or fail) into an evidence HTML page in the `shotsDir`, screenshots that page with the device's `playwright-cli`, and reads each image back as a `saw:` line plus `gap:` lines, exactly as `playwright` does. When the run contract declares an `api` object, it runs the repo's own `api.suite` instead of ad hoc `curl` and screenshots the `api.report` HTML and each `api.journal` URL. With no `playwright-cli` it records a `gap:` and saves no image, and it never installs one. `/my-command:pr` publishes an `http` run's screenshots only when they carry `saw:` lines, captioned as rendered from recorded HTTP exchanges and not loaded in a browser (ADR 0035).<!-- /include -->
  - **`via: "comment"`** is the only route, and every repository takes it whatever its visibility: one `gh pr comment --attach` per verification run, reused when the images are unchanged, with its URL reported as `comment`. Never post screenshots yourself with `gh pr comment --attach`; the verb handles the path matching.
  - **The comment is checked after it is posted, and `rendered`/`failed` are what to read.** `gh`'s exit code proves a comment exists, not that a reviewer can see anything in it: the body-to-attachment rewrite matches on the reference string, and a mismatch leaves the reference pointing at a path on the author's machine. So the verb reads the comment back, requires every attached file to have a `user-attachments` image URL and no local path left behind, and requests each of those URLs for a 2xx and image bytes. A comment reused from a previous run is checked the same way. `failed` above zero, or any `shotsWarning` about a screenshot not rendering, means the images are up but dead — **report it; do not re-post the comment by hand.**
  - **Say nothing about screenshots when it reports nothing**: a branch with none, one verified at `static`, and an `http` run with no `saw:` read-back all publish nothing by design. A `shotsWarning` means something could not be published — screenshots with no recorded verdict, which is `/my-command:verify` Step 6 having been skipped, a comment `gh` refused, or a posted comment whose images do not render — so name it in the report.
- **Assets already in the description are kept — always.** Before editing, the verb reads the PR's current body and carries every image, video, and GitHub attachment link it finds into the new one, appending any your rewrite left out under an `## Assets` heading. Write the description from the diff as you normally would: don't re-paste assets by hand, don't try to preserve them yourself, and never justify dropping one because it isn't in your bullets. An update reports how many it carried over as `assetsPreserved`.
- Pass `--draft` when `--draft`/`-d` was given. The verb only ever moves a PR *toward* draft; without the flag an existing draft stays a draft rather than being flipped in front of reviewers early.
- **Never take a PR out of draft.** Updating a draft PR updates its body (and title with `--retitle`) and nothing else — its draft state is not yours to change here. Do not run `gh pr ready`, and do not "helpfully" mark it ready because the work looks finished; only `/my-command:god` promotes a draft, deliberately, right before merging.
- The verb's own `number`/`url` is the confirmation — **never sleep-poll for the PR to appear** (`sleep 90 && gh pr list …`). A foreground `sleep` is blocked by the harness, and so is a `sleep`-and-check chain; if you genuinely need to wait on a condition, use the `Monitor` tool with an until-loop.
- <!-- include: shared/gh-identity.md -->This device is logged in as more than one GitHub account, and `gh`'s GraphQL-backed writes (`gh pr create`, `gh pr edit`) authenticate as whichever one is active — so on a repo owned by another of them GitHub answers `must be a collaborator`. That is the wrong identity, not a permission to request, and the right account is not a guess: it is the remote's owner. `my-command-tools pr` resolves it internally and reports the `identity` that worked, so nothing extra is needed there. For any other `gh` write, ask the toolkit — `my-command-tools identity` names the `owner`, the `active` account, and the one plain `select` command, and `my-command-tools identity --select` runs it. **Never compose `GH_TOKEN="$(gh auth token --user <login>)" <command>`**: an assignment wrapping a command substitution is refused on shape, and it guesses at a login the remote already states.<!-- /include -->

## Step 5 — Tear down the worktree, if it is yours

If this session is running in a git worktree (`worktree: true` from step 1), teardown is yours **only if this session created that worktree and no command that invoked you owns its teardown**:

- **Dispatched as a subagent? Skip teardown entirely.** `/my-command:task --sub` Step 3 runs `/my-command:clean` + `/my-command:pr` in a fresh subagent and removes the worktree itself once you return; any other command that hands you a workspace it set up works the same way. You are not the owner, `ExitWorktree` will refuse, and `git worktree remove` refuses too while the owning session's liveness lock is live — so don't call either. Report the PR and leave the directory alone.
- **Invoked inline by a command that owns the worktree? Skip it too.** Without `--sub`, `/my-command:task` runs `/my-command:clean` + `/my-command:pr` inline, so you're in the very session that created the worktree and `ExitWorktree` would not refuse — but teardown is still that command's Step 3, immediately after you return, and it has a push check to run first. Report the PR and leave the workspace alone.
- **Otherwise remove it** — the branch is already pushed, so dropping the local copy keeps the branch checkout-able later without losing work. Call the `ExitWorktree` tool with `action: "remove"` **and** `discard_changes: true` in the same call. Expect this task's commits to live on the worktree — step 4 pushed them, so force-removing discards only the redundant local copy, not the remote branch. Passing `discard_changes: true` up front avoids the refuse-then-retry round-trip.
- **If `ExitWorktree` refuses because this session doesn't own the worktree**, don't retry `remove`. <!-- include: shared/worktree-ownership.md -->**Remove a worktree through the same mechanism that created it.** One created by `git worktree add` or `my-command-tools worktree begin` is not owned by the session worktree tool merely because the session later entered it via `EnterWorktree({path})` — `ExitWorktree` refuses to remove it. Step back out with `action: "keep"`, then run `my-command-tools worktree end --branch <branch>` from outside the worktree; it re-verifies the branch reached origin before removing, so push rather than forcing if it refuses. If it refuses because another live session still holds the worktree, stop and report the path as left in place — never force past a live lock. **Whatever removes the worktree, stop the processes rooted in it first.** `worktree end` does this itself, and `ExitWorktree` does not: a dev server or watcher started inside a worktree outlives the directory, and where the repo symlinks shared state into each worktree, a survivor writing through the dangling path can empty the shared store (ADR 0027). Run `my-command-tools worktree reap --path <worktree path>` immediately before `ExitWorktree({action: "remove"})`, and pass `--no-reap` to `end` only when a survivor is deliberate.<!-- /include --> This is the `/my-command:fb --target` and `/my-command:review` flow, where the worktree was entered rather than created.
- **A worktree T3 Code made for this thread** (`t3_worktree_status` reports `attached: true` at this path): leave it. The thread is still bound to it, and it goes away with the thread.
- If NOT in a worktree, skip this step entirely (do not touch the working tree).

## Step 6 — Report back

Report back the PR number and URL, together with the four counts from step 3 and whether the `unslop` pass ran or was skipped for want of the skill. <!-- include: shared/text-only-turn.md -->Deliver that report in this run's **closing turn** — the terminal step below — rather than alongside the tool call that precedes it.<!-- /include -->

## Notes

- Do NOT commit or create new commits — only push existing commits and write the PR metadata. A caller whose commit failed hands back to retry it.
- <!-- include: shared/classifier-refusal.md -->A classifier refusal is not evidence that repository protections should be weakened. Inspect the refused command first; when the intended operation is safe and the refusal looks incidental to the command's shape — an over-broad chain, pipe, or extra flag — retry only the smallest exact command, never an allowlisted Bash pattern or a permission-settings change. **The remedy is always the command's form, and the two common refused shapes each have one:** a chained read-only probe (`head <file>; ls -l <dir>`) is refused as one command and succeeds when reissued as the single bare command you actually needed, so drop the chain rather than the intent — and where the probe was reading a file, `Read` answers it with no shell to judge; a heredoc composing a file is refused wholesale inside an isolated worktree, which is exactly where these runs work, so compose it with `Write` and change it with `Edit` instead of reaching for a quoting trick. **One refusal in this family is correct and stays correct:** a probe that names a `.env` file is refused because of the file, not the shape, and no smaller form of it is the fix — never rewrite it, never allowlist it, and never work around it. If you need a value from `.env`, ask me to run the command myself with `! <command>`.<!-- /include -->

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
