---
name: task
description: Take a plain-language task from criteria through implementation, verification, cleanup, and an open pull request.
---

# Task to Pull Request

Parse `--here`, `--worktree <path>`, `--base <branch>`, `--spec <dir>`, `--draft`, `--sub`, `--no-verify`, `--no-implement`, `--jev`, and `--add <skill prompt,...>`; remaining text is the task criteria.

`--jev` asks an optional judgement layer a question set at two fixed points in the
run and writes what came back into the closing report beside what the run actually
did. **It is record-only: no answer changes anything.** It is off unless typed, and
off again unless `TYPESAFE_API_KEY` is set in the environment — with no key the run
says nothing at all about it, not an error, not a warning, and not a line in the
report, so a run on a device without a key is indistinguishable from one before the
flag existed. Neither gate alone sends anything.

The flag also implies recording, because an answer nobody wrote down is not worth
asking for: the run opens a recorder session through the repository helper, routes
every call through it, and closes it at the end. A run that cannot open one asks
nothing and reports that rather than asking without recording. Its spend is capped
per run rather than per process, since one process can carry many runs and the
number a person authorises is a run's. Adding `--dry-run` prints the exact request
body for each site and the hosts it would reach, then sends nothing; that printing
is deliberately ungated, because requiring the opt-in to read what the opt-in would
send would invert the point of it.

Two sites are wired and neither acts. Before step 6 boots anything, one `noul` per
changed file asks whether that change is involved enough to warrant a rework pass
before verification — no such pass is scheduled or withheld either way. At step 6's
second skip condition, one `noul` asks whether the diff reaches a surface the
application serves, beside the glob match that already decides it; the glob still
decides. On any failure — a refused key, a rejected body, a timeout, an answer below
the floor — report it and carry on unchanged. No failure here alters an outcome.

The state both sites are asked about is an object carrying `changedFiles`, this run's
changed paths as an array of strings, plus a bounded shape-only digest of what the
diff changed in each of them. **`changedFiles` is not optional for the per-file
site**: without it that site expands to no questions and asks nothing, reporting a
reason indistinguishable from an empty diff. The expansion is capped at a fixed
number of files per run, because a run's token budget is charged from a reply and
therefore cannot bound the first request; an uncapped one would be refused whole and
lose every answer in it. Keep the state path-shaped and diff-shaped — no goal, no
prose, no transcript.

`--no-implement` mirrors `--no-verify`: skip step 4's implementation entirely and
run every other step over the work the branch already carries. The criteria then
name what the verifier should prove rather than what to build, and they are
optional — with none given, the verifier infers intent from the diff and the pull
request body. Step 7's has-work check stays the only guard against an empty pull
request; the verification loop may still commit repairs. It is normally reached
through the feedback workflow rather than typed here, because this workflow can
only cut a new branch or stay on the current one, and verifying existing work
means checking an existing branch out into a worktree, which the feedback
workflow's `--target` does. With `--no-verify` as well, the run does nothing but
cleanup and pull request — legal, but say so. Teardown ownership is unchanged.

`--spec <dir>` builds from a spec folder the team's own spec tooling wrote, such
as `specs/001-language-preference`. A repository states how it wants that run
shaped in a workflow contract, which `my-command-tools workflow` prints: read
from a file inside the git common dir (`localPath`, shared by every worktree of
the clone and never committed), else from the repository's
`scripts/bootstrap-worktree.sh --print-workflow-contract`. A null contract keeps
the default shape, and a developer who follows a team's workflow alone writes the
local file, so nothing about it lands in the team's repository. Before the
workspace exists, run `my-command-tools workflow --spec <dir>`:
- A missing folder stops the run; never write a spec to fill it.
- Open `[NEEDS CLARIFICATION]` markers (`spec.clarifications` above zero) stop
  the run. Name the count and leave them to the team's clarify step; an answer
  guessed here reads as a decision the spec's owner made.
- `branches.model: stacked` makes the spec branch (`spec.branch`, named by
  `spec.md`'s `**Feature Branch**:` line or else the folder) the base, unless
  `--base` was typed. It stops the run when origin does not have that branch.
  Name this run's branch `feat/<folder name>`.
- The spec's acceptance scenarios and functional requirements are the criteria
  to build and to verify; criteria typed after the flags narrow them, never widen
  them. `tasks.md` is the plan: work its open tasks in dependency order and tick
  each checkbox in the commit that finishes it.
- Spec edits found during implementation stay on this branch; never push to the
  spec branch.
- The pull-request step receives `--spec <dir>`, and under `stacked` also
  `--base <spec branch>`, so the PR targets the spec branch. Merging the spec PR
  and deleting its branch retargets this one to the default branch, so the
  implementation cannot land first.

Before the first tool call, record this pipeline as a task list whose **last item
is step 9's closing turn**, kept as its own item and left open until nothing else
remains. A compaction carries that list forward; it does not carry these
instructions, so the item is the only surviving record that the run owes an
outcome. Resolve it in the same tool-call turn as the run's last piece of real
work — the teardown, the final verification, the closing PR call — so the list
is already clean when that turn returns and the only thing left to do is speak.
Never leave marking it as a call of its own after the work ends: a run whose
last scheduled action is a bookkeeping tool call ends on that call, the mark
lands every time, and the message meant to follow it never arrives.

1. Resolve requested add-on skills from the skills installed on this device, read their complete instructions, and place them in the pipeline according to their prompts.
2. Set up the workspace before editing. `--worktree <path>` means the checkout is
   already there and belongs to whoever dispatched this run: read its state, work
   through absolute paths beneath it, pass that path as the working directory to
   every helper verb, and make no worktree of your own — no `worktree begin`, no
   session-level move into it, and skip step 3, which the dispatcher already ran.
   Report the path as still standing at the end instead of removing it. Otherwise,
   unless `--here`, use
   `my-command-tools worktree begin --bootstrap` when available to fetch and
   create a dedicated `.codex/worktrees/<type>/<summary>` worktree from the
   latest requested base. Verify the branch, worktree, and base; never implement
   on the default branch. **The path the helper reports is this run's working
   root: resolve every read, edit, commit and working-directory flag beneath it
   as an absolute path, whether or not the session itself ever moves.** That is
   the normal mode, not a recovery from something refused. A session-level move
   into the checkout is optional and belongs to one kind of run only — one the
   user invoked directly, in the repo the session started in; a dispatched run
   starts at a repository root, where that tool refuses outright, so it does not
   call it at all. Where it is called, address the checkout by the absolute path
   just reported, copied byte for byte, entering the existing checkout rather
   than asking for a new one by name. Teardown is the repository helper's
   `worktree end` from outside the path, after stepping the session back out
   without removing anything.
3. Run repository bootstrap when available. Otherwise link only ignored environment files, install dependencies separately, and regenerate touched artifacts in the worktree.
4. State the criteria, inspect existing targets, follow `AGENTS.md`, plan
   non-trivial work, reproduce bugs, implement completely, and run
   `my-command-tools verify` when available. **Wait for it with one call, never
   by polling:** start it with `--background`, then send the
   `my-command-tools verify --wait <verdict>` command it reports under
   `wait.blocking` as a plain foreground shell call with a 600-second timeout. It
   blocks until the gates finish and prints that run's whole report. Do not read
   the report while the run is going — it is written atomically at exit, so until
   then it does not exist and every early read returns the same nothing. Use
   Codex-native tools in the
   session, including shell/filesystem tools, installed skills, browser or
   computer-use tools for required visual proof, and subagents only when the user
   or repository instructions allow delegation.
5. Run the repository's anti-slop lint before any cleanup or pull-request step,
   when the repository defines a `lint:anti-slop` script at its root. Read the
   root manifest for that script; if it is absent, skip this step and record it
   as skipped in the run's report and pull-request description, never adding the
   script, installing a plugin, or editing lint configuration to make it
   runnable. When it is present, run it from the repository root and fix what it
   reports on this run's own changes — code, structure, and naming are all in
   scope here, unlike the comment-only cleanup skill, which is why the check
   lives in this pipeline rather than there. A finding on a line this run never
   touched is pre-existing: name it in the report instead of widening the diff.
   Because the fixes are code changes, re-run the repository's verification gates
   afterwards as a **fresh** run, blocking on the wait command that new run
   reports rather than re-sending the earlier one — the earlier verdict is
   already written, so re-waiting on it returns the pre-fix report at once and
   verifies nothing. Treat a failing verdict as this step being unfinished. The lint's output is input, not a gate:
   a finding deliberately left standing is reported with its reason, never
   silenced by editing lint configuration.
6. Verify the change against the running application before any cleanup or
   pull-request step, unless the invocation asked to skip it. Skip and record the
   skip when the repository declares no run contract — its bootstrap script
   printing none, and no dev, start, or preview script to detect — and skip and
   record it when the diff touches nothing the application serves and changes no
   HTML page. A changed HTML page that no route glob matches is served rather
   than skipped, even in a repository with no application: the repository
   helper's static mode, `my-command-tools app start --static <file>` once per
   page, serves their deepest common directory read-only on an ephemeral
   loopback port, needs no configuration, runs beside a booted application, and
   prints one URL per page for the agent to open; a diff of static pages alone
   boots nothing else. Never write a
   bootstrap or add a script to make this step runnable; a repository with no
   application has not opted in. Otherwise boot the application through the
   repository helper on an ephemeral port, sweep the stale browser daemons
   through that same helper before any browser starts — it closes only the ones
   older than an hour whose session name matches this repository's own scheme,
   so a round that died before its own teardown is cleaned up by the next run
   rather than by nobody — read this round's session name from the helper, which
   derives it from the branch and the round number so a later sweep recognises
   it, then spawn the verification agent once with
   the task criteria — under `--no-implement`, the intent to prove, or none, in
   which case the agent infers it from the diff and pull request body — the
   changed files, the run contract, the static page URLs, the screenshot
   directory (asked of the screenshot helper's `dir` action when no worktree
   reported one, as on the current checkout), and that session name with its closing
   command — the agent closes the session it opened, by that exact name, before
   it replies, on every ending including the failed ones — plus the newest
   earlier run's shots as a baseline when the screenshot helper reports one,
   stated as for comparison only: the agent describes what changed in its
   observation lines, never copies a baseline image into this run's screenshot
   directory or records one, and captures a before/after pair in this run, the
   before on the base branch, or omits it — and continue that
   same agent by message each round against that same booted server, carrying
   that round's own session name. Repair in
   this run's own context, which holds the criteria; the agent observes and never
   edits code. Loop to at most twelve rounds, then stop the application through
   the repository helper on every exit path, including a refusal or an early
   stop. Green means the criteria are demonstrably true in the running
   application, not that nothing crashed: an agent that cannot name the route,
   the interaction, and the observed result reports `unverified` instead. An
   API-only change runs at the HTTP tier: the agent runs the contract's `api`
   suite when it declares one, else ad hoc requests, records every exchange into
   an evidence HTML page, photographs it with the device's `playwright-cli`, and
   reads each image back like a browser screenshot, recording a gap and no image
   when that tool is absent. Record the loop's tier, verdict, rounds, read-backs
   and gaps beside the screenshots, naming the directory they were saved in when
   it is not the run's own so the helper copies them in first; the pull-request workflow publishes them for
   a browser tier, or for the HTTP tier when they carry read-backs. The
   verdict is advisory — the pull request opens either way, the verdict and round
   count go into its description, and no downstream workflow treats a red result
   as a reason not to merge, because a check that can block shipping is one people
   switch off. Repository-wide smoke scenarios are optional and off by default,
   and persisted browser specification files are out of scope. A browser session
   is a persistent daemon owning a tree of about ten processes that outlives the
   agent which started it, so it is closed by the round that opened it and swept
   by the next run; nothing ever closes every session on the device, which would
   take a browser a person is driving.
7. Add changelog work when the repository tracks it, in the repository's own
   convention: its written guidance, then a changelog skill or command it ships,
   then the shape of its newest entries. Only when it states none, write one
   bullet per user-visible change with a short bold lead and a sentence or two,
   at most one "because" clause, no nested lists, and no internal wiring that
   changes nothing someone sees. Commit logical scoped
   changes with explicit paths through `my-command-tools commit` when available;
   never sweep in unrelated work. For a multi-line message, write it to a file and
   pass `--message-file <absolute path>` rather than piping a heredoc on stdin — a
   heredoc is refused wholesale inside an isolated worktree, which is where this
   step runs. `1Password: failed to fill whole buffer` with
   `fatal: failed to write commit object` is an unapproved signing prompt, not a
   repository problem: the commit did not happen and the tree is untouched. Retry
   the same commit once after the prompt is approved. Never rewrite the commit,
   pass `--no-gpg-sign`, or change the repo's signing configuration to get
   around it.
8. Use `my-command-tools state` when available for the no-change gate. If the run
   produced no relevant commits or edits, report that the criteria already hold
   and safely remove any worktree.
9. Otherwise run `$clean`, commit any cleanup, then run `$pr`. Run that pair in
   this session by default and delegate it to a single subagent only when `--sub`
   was requested; the order, cleanup commit, and PR result are identical either
   way. After the PR exists, confirm the worktree is clean and its HEAD is on the
   remote branch, remove it from outside the worktree, and report branch, checks,
   commits, PR, and teardown.
   - Remove a worktree through the same mechanism that created it. One created by
     `git worktree add` or a repository helper is not owned by a session worktree
     tool merely because the session later entered it. If a tool reports the
     session does not own it, do not retry that tool: step back out and remove it
     through the repository helper from outside the worktree, which re-verifies
     the branch reached origin. If another live session still holds it, stop and
     report the path as left in place.
10. Close the run in a text-only turn: one final message carrying text and zero
   tool calls, sent after the last tool call returns rather than alongside it. A
   run's outcome is recorded only from a message with no tool call in it, so
   ending on one — or bundling the report into one — records no outcome at all.
   This step is never skipped and never delegated. Every exit routes through it:
   PR opened, nothing to do, verification still failing, blocked, refused,
   abandoned, or waiting on an answer. Lead with one self-contained line naming
   what shipped and the PR, or what stopped the run and where the work sits. Under
   `--sub` the subagent's report is not this turn; close the run in this session
   after its result returns. If a compaction dropped the task list, close the run
   anyway.

   Which turn that is depends on how this run was invoked, and there are exactly
   three cases. Invoked directly by the user, this is the outermost run and it
   closes in a text-only turn as above. Invoked inline by another command in the
   same session, as a step of that invoker's own pipeline, it hands back without
   spending a text-only turn: the report and the return marker go out as text in
   the same message that carries the invoker's next tool call, so the turn
   continues into the invoker's next step instead of returning control to the
   user. A text-only turn there ends the whole assistant turn and strands every
   step the invoker still owes, which is how a live pipeline comes to read as
   abandoned. Dispatched as a subagent, it closes in its own text-only turn like
   an outermost run, because its final message is a report to the parent session
   rather than a turn in the parent's conversation. The return marker is written
   exactly once in all three cases, alone on the last line of the message that
   hands control back — never weakened, deferred to a later message, or dropped
   because the turn continues.

   Anchor that turn before the first tool call: put "close the run in a
   text-only turn" in the todo list as its own final item, because the todo
   list is live session state that a compaction carries forward and this prompt
   is not. Resolve it in the same tool-call turn as the run's last piece of
   real work, so the list is already clean when that turn returns and the only
   thing left to do is speak; never leave marking it as a call of its own after
   the work ends, because a run whose last scheduled action is bookkeeping ends
   on that call and the message meant to follow it never arrives. A compaction
   boundary is a checkpoint, not an ending — a recap prompt, a background-task
   notification, or a session-continuation preamble each mean the run is still
   owed its turn, so answer in text alone, say where the run stands, and
   restore the todo item if it did not survive. Each side of a boundary records
   its own standing, because a run split across two transcripts is two runs to
   the record. Every message from the user opens a task in the same transcript,
   and only a reply carrying text and no tool call closes it, so answer a
   mid-run question, correction, or recap in text before returning to tool
   calls. A reply to another session is not that turn either: a message-sending
   call is still a tool call, so send the reply, let it return, then close in
   text alone.

Validation limitations do not stop PR creation when useful in-scope recovery is exhausted; document them in the PR. Never force-remove dirty or unpushed work.

## Git call shape

- `gh`'s GraphQL-backed writes (`gh pr create`, `gh pr edit`) authenticate as
  whichever account is active, and this device is logged in as more than one, so
  a repo owned by another of them answers `must be a collaborator`. That is the
  wrong identity, not a permission to request, and the right account is the
  remote's owner rather than a guess: the repository helper resolves it for its
  own PR write, and reports and selects it for any other `gh` call. Never wrap a
  command in a `GH_TOKEN="$(gh auth token --user …)"` assignment — that shape is
  refused on sight; REST is the remaining fallback.
- Give a multi-line commit message or PR description to the repository helper as
  a **file path**, written with the file-writing tool. Piping one in means
  composing it in the shell, which is a heredoc, which is refused inside an
  isolated worktree.
- If the repository helper answers `command not found`, its shim is not linked
  onto PATH. Reach it at the device install path under the Claude or Codex home
  and run its `doctor` verb through that path, which prints the exact link
  command; do not fall back to hand-rolled git.
- As a narrow exception to the general rule to chain dependent mutations, issue
  branch-lifecycle operations such as checkout/switch, pull, remote-branch
  inspection, and local branch deletion as individual shell calls. Put status
  output, pipes, and follow-up verification in separate read-only calls.
- A classifier refusal is not evidence that repository protections should be
  weakened. Inspect the refused command first; when the intended operation is
  safe and the refusal looks incidental to the command's shape — an over-broad
  chain, pipe, or extra flag — retry only the smallest exact command, never an
  allowlisted Bash pattern or a permission-settings change.
