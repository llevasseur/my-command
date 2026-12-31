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

Inside T3 Code (this session can call `mcp__t3-code__*` tools), run `my-command-tools section t3-host` before the first step and follow it alongside this command.

## Flags

Parse these off the front of the `<command-args>` block above; everything else is the title/extra context.

- `--draft` / `-d` — mark the PR as a draft. Default is **not** draft.
- `--base <branch>` — the branch a new PR targets, passed to `my-command-tools pr`. Without it the verb targets the repo's default branch. Step 1 settles it.
- `--spec <dir>` — the spec folder this branch implements. Step 3 adds a `## Spec` section for it.

## Step 1 — Read the state

Read the state: `my-command-tools state`. If `onDefaultBranch` is true, stop and tell me to switch to a feature branch first. Note `worktree` — step 5 needs it.

**Settle the base before writing anything.** A PR aimed at the wrong branch shows every commit of the branch it was cut from. Take the first that applies:

1. **`--base` was given** (`/my-command:task --base`, or the spec branch under a `stacked` contract): use it.
2. **The branch already has an open PR** (`gh pr view --json number,baseRefName`): pass no `--base`. The verb updates body and title only and leaves the PR's base alone; retarget with `gh pr edit <n> --base <branch>` only when I ask.
3. **The branch is stacked on another open PR:** list heads with `gh pr list --state open --json headRefName`, then run `git merge-base --is-ancestor origin/<head> HEAD` for each, in parallel. A head that is an ancestor is the branch this one was cut from; when several are, take the one the others are ancestors of. Pass it as `--base`.
4. **None of those:** the default branch, so pass no `--base`.

When the base is not the default, re-read `my-command-tools state --base origin/<base>` so Step 2's `commits` and `diffStat` cover this branch's work only.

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
- **A browser-verified branch shows its screenshots on the PR, whether or not the repo is public, and so does an API-only branch whose `http` evidence was read back.** The verb publishes the newest verification run as one Markdown pull request artifact named `verification`: verdict, tier, rounds and commit, recorded failures, each screenshot under a bold label with one sentence on what it proves, "What these shots do not prove", and the verifier's clean pass video when a green run has one. It is attached to the PR's head commit, because GitHub lists only the head's artifacts. The document and the PR body still name the commit that was verified, and how many commits before the head it is. **The gate is the recorded tier, not the diff or the verdict**, and the labels, sentences and gaps are the verifier's own read-back as `shots record` stored them. On `http` the caption opens by saying the images were rendered from recorded HTTP exchanges and were not loaded in a browser. <!-- include: shared/http-tier-evidence.md -->**The `http` tier photographs its exchanges, not the app.** It writes every HTTP exchange it ran (method, URL, status, key headers, body, and each assertion with pass or fail) into an evidence HTML page in the `shotsDir`, screenshots that page with the device's `playwright-cli`, and reads each image back as a `saw:` line plus `gap:` lines, exactly as `playwright` does. When the run contract declares an `api` object, it runs the repo's own `api.suite` instead of ad hoc `curl` and screenshots the `api.report` HTML and each `api.journal` URL. With no `playwright-cli` it records a `gap:` and saves no image, and it never installs one. `/my-command:pr` publishes an `http` run's screenshots only when they carry `saw:` lines, captioned as rendered from recorded HTTP exchanges and not loaded in a browser (ADR 0035).<!-- /include -->
  - **`shotsUnlabelled` means no screenshots went up, and this run labels them before it reports.** The PR is already created or updated; only the screenshots were held back. The field lists each unlabelled image by its absolute path in the device's shots folder. First look for that file's `saw:` line in what the verifier or `/my-command:task` handed over, and pass it unchanged. For any image with no line, open it at that path with `Read` (in the shots folder, never on the PR), look at it, and write a label of a few words naming the view and one sentence on what it shows: what it proves, or that it proves nothing. Record them all in one `my-command-tools shots describe` call, with one `--shot "<absolute path> | <label> | <sentence>"` per image. When its `undescribed` comes back empty, re-run the same `my-command-tools pr` call. Never invent a claim the image does not show, and never pass `--no-shots` to get past this.
  - **`via` says which route was used, and it is never both.** `artifact` comes with the URL, the verified `commit`, the `head` it is attached to, and a `status`: `created`, `updated` (a new version under the same name), `moved` (the same evidence, now on the new head, with no upload), or `unchanged` (nothing was written). When `position` is set, report it: the head is later than what was verified. A failed move is a `shotsWarning`, and the evidence is still up. `comment` is the fallback, a `## Screenshots` comment, and `fallback` says why: the `gh pr-artifact` extension is missing, the record names no commit, or publishing failed. When GitHub cannot say whether an artifact is already up, nothing is posted and `shotsWarning` says so: run the same `my-command-tools pr` call once more, and report it if it repeats. Report the route, and the reason for a fallback. When the extension is missing, give the install command `fallback` names and leave running it to me. Never publish either by hand.
  - **The verb writes one `**Verification:**` line at the end of the PR body**, with the verdict and a link to the artifact, and replaces it on a re-run. The Artifacts tab is a preview each reader turns on, and the line says what to do when the link opens the plain PR page. It is a hint for that reader, not something the run found missing. Never write or copy that line yourself.
  - **What was published is read back, and `rendered`/`failed` are what to read.** Every image must have a `user-attachments` URL that answers with image bytes, and no path from this machine may be left behind. `failed` above zero, `recording: "failed"`, or a `shotsWarning` about rendering means something is up but dead: **report it; do not re-post it by hand.** `leftOut` names earlier runs whose images are nowhere on the PR, and `dirty` says the checkout had uncommitted changes when it was verified: report both.
  - **Say nothing about screenshots when it reports nothing**: a branch with none, one verified at `static`, and an `http` run with no `saw:` read-back all publish nothing by design. A `shotsWarning` means something could not be published, such as screenshots with no recorded verdict because `/my-command:verify` Step 6 was skipped, so name it in the report.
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
- **If `ExitWorktree` refuses because this session doesn't own the worktree**, don't retry `remove`. <!-- include: shared/worktree-ownership.md -->**Remove a worktree through the same mechanism that created it.** One created by `git worktree add` or `my-command-tools worktree begin` is not owned by the session worktree tool merely because the session later entered it via `EnterWorktree({path})` — `ExitWorktree` refuses to remove it. Step back out with `action: "keep"`, then run `my-command-tools worktree end --branch <branch>` from outside the worktree; it re-verifies the branch reached origin before removing, so push rather than forcing if it refuses. If it refuses uncommitted changes, commit and push the ones that belong to the work, or leave the worktree and report its path. After either push, run `my-command-tools evidence <branch>` so the PR's evidence stays on its head. If it refuses because another live session still holds the worktree, stop and report the path as left in place — never force past a live lock. **Whatever removes the worktree, stop the processes rooted in it first.** `worktree end` does this itself, and `ExitWorktree` does not: a dev server or watcher started inside a worktree outlives the directory, and where the repo symlinks shared state into each worktree, a survivor writing through the dangling path can empty the shared store (ADR 0027). Run `my-command-tools worktree reap --path <worktree path>` immediately before `ExitWorktree({action: "remove"})`, and pass `--no-reap` to `end` only when a survivor is deliberate.<!-- /include --> This is the `/my-command:fb --target` and `/my-command:review` flow, where the worktree was entered rather than created.
- **A worktree T3 Code made for this thread** (`t3_worktree_status` reports `attached: true` at this path): leave it, because the thread is still bound to it. T3 does not remove it when the thread is deleted, so report its path as still there, to be removed by hand.
- If NOT in a worktree, skip this step entirely (do not touch the working tree).

## Step 6 — Report back

Report back the PR number and URL, together with the four counts from step 3. <!-- include: shared/text-only-turn.md -->Deliver that report in this run's **closing turn** — the terminal step below — rather than alongside the tool call that precedes it.<!-- /include -->

## Notes

- Do NOT commit or create new commits — only push existing commits and write the PR metadata. A caller whose commit failed hands back to retry it.
- <!-- include: shared/classifier-refusal.md -->A classifier refusal is not evidence that repository protections should be weakened. Inspect the refused command first; when the intended operation is safe and the refusal looks incidental to the command's shape — an over-broad chain, pipe, or extra flag — retry only the smallest exact command, never an allowlisted Bash pattern or a permission-settings change. **The remedy is always the command's form, and the two common refused shapes each have one:** a chained read-only probe (`head <file>; ls -l <dir>`) is refused as one command and succeeds when reissued as the single bare command you actually needed, so drop the chain rather than the intent — and where the probe was reading a file, `Read` answers it with no shell to judge; a heredoc composing a file is refused wholesale inside an isolated worktree, which is exactly where these runs work, so compose it with `Write` and change it with `Edit` instead of reaching for a quoting trick. **One refusal in this family is correct and stays correct:** a probe that names a `.env` file is refused because of the file, not the shape, and no smaller form of it is the fix — never rewrite it, never allowlist it, and never work around it. If you need a value from `.env`, ask me to run the command myself with `! <command>`.<!-- /include -->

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
