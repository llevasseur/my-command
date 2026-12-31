---
name: pr
description: Create or update the current branch's pull request with a concise, accurate description.
---

# Pull Request

Inside T3 Code, run `my-command-tools section codex-t3-host` before setup. Its workspace, linking and pause rules override the steps and closing turn below. A watch or handoff pauses without `RETURN`. Resume the same run and close only once.

Open each step with `STEP <n>/<N>` and its name, once per entry. Count the top-level numbered steps, including skipped ones in the denominator.

Parse `--draft` / `-d`, `--base <branch>`, and `--spec <dir>`; treat remaining text as optional title or context.

`--base` is the branch a new PR targets, handed to `my-command-tools pr`, and the
repository's default branch without it. Settle it before writing the body, taking
the first that applies: a `--base` the caller gave; no `--base` when the branch
already has an open PR, since the verb leaves an existing PR's base alone
(retarget with `gh pr edit <n> --base <branch>` only on request); the head of an
open PR that is an ancestor of `HEAD` (`gh pr list --state open --json
headRefName`, then `git merge-base --is-ancestor origin/<head> HEAD` for each,
taking the nearest when several match), since the branch is stacked on it;
otherwise the default branch. With a non-default base, read
`my-command-tools state --base origin/<base>` so the commits and diff describe
this branch's work only. `--spec` names the spec folder the branch
implements: add a `## Spec` section of at most two bullets, whatever shape the
repository uses otherwise — a link to `<dir>/spec.md`, and the `tasks.md`
progress `my-command-tools workflow --spec <dir>` reports as done of done plus
open.

1. Refuse the default branch. Derive an accurate title and a bulleted body from
   commits and the full branch diff.
2. Write the body to a file. The repository's own convention decides its shape:
   follow the first of written guidance in `CLAUDE.md`, `AGENTS.md`, or
   `CONTRIBUTING.md`; a PR template (`.github/pull_request_template.md` or
   `.github/PULL_REQUEST_TEMPLATE/`) or a PR skill or command the repository
   ships, whose sections you fill rather than replace; then the last few merged
   PR bodies (`gh pr list --state merged --limit 5 --json body`), matching their
   sections, headers, and length. Only when the repository states none, use this
   fallback: bullets only, so a line that is neither a `-` bullet nor a `##`
   header does not belong; the first line is a header, never prose; one idea per
   bullet, one to two sentences, splitting or cutting a bullet that reads as a
   paragraph; headers only when the bullets need grouping, in sentence case and
   a few words each. Size is measured by `my-command-tools pr`, which returns
   `bodyWarnings` when the body runs long or carries no bullet; read a warning
   as a cut to make, then update the PR.
   - Whatever the shape, the body is for the reviewer, and it is not a record
     of the author's work. Requirement-by-requirement compliance notes, verification and gate output,
     docs inventories, and "what I checked" material each earn one terse bullet
     or none. Any section that exists to prove the task was done belongs in the
     run's closing turn instead. The test for a line: would a reviewer who never
     saw the request act differently for having read it?
   - Cut the slop before publishing, then count. Word count, em dashes, bold
     runs, and lines that are neither bullet nor header — run those over the body
     file immediately before the publish call and state the numbers in the
     report. A rule that is checked survives; a rule that is only stated does not.
3. Use `my-command-tools pr` when available to push and create or update the PR
   without embedding credentials. Preserve existing body assets. Convert to
   draft only when requested; never silently mark a draft ready.
   - A branch whose screenshots were taken by a browser gets its newest
     verification run published as one Markdown pull request artifact named
     `verification`, and so does an `http` run whose recorded evidence images the
     verifier read back. It holds the verdict, tier, rounds and commit, the
     recorded failures, each screenshot under a bold label with one sentence on
     what it proves, "What these shots do not prove", and the verifier's clean
     pass video when a green run has one. An `http` caption says the images were rendered
     from recorded HTTP exchanges and were not loaded in a browser; an `http`
     run with no read-back publishes nothing. It is attached to the PR's
     head commit, because GitHub lists only the head's artifacts. The document
     and the PR body still name the commit that was verified, and how many
     commits before the head it is. The gate is the recorded tier, not the diff
     or the verdict.
   - A shot with no recorded line is never published: the helper publishes no
     screenshots and lists each unlabelled image under `shotsUnlabelled`, by its
     absolute path in the device's shots folder. The PR itself is already created
     or updated. For each listed image, use its `saw:` line from what
     verification handed over, unchanged, if there is one; otherwise open the
     image at that path in the shots folder (never on the PR), look at it, and
     write a label of a few words naming the view and one sentence on what it
     proves, or that it proves nothing. Record them all with one
     `my-command-tools shots describe --shot "<absolute path> | <label> | <sentence>"`
     call, one `--shot` per image, then run the same publish call again once
     nothing is left undescribed. Never invent a claim the image does not show,
     and never switch screenshots off to get past this.
   - `via` says which route was used, and it is never both. `artifact` comes with
     the URL, the verified `commit`, the `head` it is attached to, and a status:
     `created`, `updated`, `moved` when the same evidence went to the new head
     with no upload, or `unchanged` when nothing was written. Report `position`
     when it is set: the head is later than what was verified. A failed move is
     a warning, and the evidence is still up. `comment` is the fallback, a `## Screenshots` comment,
     and `fallback` says why: the `gh pr-artifact` extension is missing, the
     record names no commit, or publishing failed. When GitHub cannot say whether
     an artifact is already up, nothing is posted and the warning says so: make
     the same call once more, and report it if it repeats. Report the route, and
     the reason for a fallback. When the extension is missing, give the user the
     install command `fallback` names; do not run it. Never publish either by
     hand.
   - The helper ends the PR body with one `**Verification:**` line giving the
     verdict and a link to the artifact, and replaces it on a re-run. The
     Artifacts tab is a preview each reader turns on, and the line says what to
     do when the link opens the plain PR page. That is a hint for the reader,
     not something the run found missing. Never write or copy that line.
   - What was published is read back and reported as a rendered count and a failed
     count: every image must have an attachment-host URL that answers 2xx with
     image bytes, with no local path left behind. A failed count above zero, or a
     failed `recording`, means something is up but dead: name it in the report
     and do not re-post it by hand. `leftOut` names earlier runs whose
     images are nowhere on the PR, and `dirty` says the checkout had uncommitted
     changes when it was verified; report both. Report nothing about screenshots
     when the helper reports nothing. A warning means something could not be
     published, so name it.
   - **Hand the body over as a file, never on stdin.** Write the description to a
     path and pass `--body-file <absolute path>`. A description is multi-line, and
     a heredoc is refused wholesale inside an isolated worktree, which is where
     this runs (ADR 0026).
   - A `must be a collaborator` GraphQL error is the wrong identity, not a
     permission to request. `gh`'s GraphQL-backed writes (`gh pr create`,
     `gh pr edit`) authenticate as whichever account is active, and this device is
     logged in as more than one. The right account is the remote's owner, not a
     guess: the repository helper resolves it for its own PR write, and reports
     and selects it for any other `gh` call. Never wrap a command in a
     `GH_TOKEN="$(gh auth token --user …)"` assignment — that shape is refused on
     sight; REST is the remaining fallback.
   - The verb measures the body it is handed and returns `bodyWarnings` when it is
     over budget or carries no bullets. It warns; it never refuses.
4. Do not create commits. If the owning workflow asks this skill not to tear down
   its worktree, leave it intact. Keep borrowed and T3-owned paths. Otherwise remove a linked worktree only after
   confirming it is clean and its HEAD exists on the remote branch.
   - Remove a worktree through the same mechanism that created it. One this
     session merely entered is not owned by the session worktree tool; step back
     out, then remove it through the repository helper from outside the worktree,
     which re-verifies the branch reached origin. If another live session still
     holds it, stop and report the path as left in place.
5. Report the PR number and URL, the counts from step 2, and whether the
   slop-cutting pass ran.

## Git call shape

- A classifier refusal is not evidence that repository protections should be
  weakened. Inspect the refused command first; when the intended operation is
  safe and the refusal looks incidental to the command's shape — an over-broad
  chain, pipe, or extra flag — retry only the smallest exact command, never an
  allowlisted Bash pattern or a permission-settings change.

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
