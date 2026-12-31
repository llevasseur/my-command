---
type: spec
title: Command toolkit
description: The device-wide `my-command-tools` CLI that commands call for the deterministic git/gh plumbing of a workflow run, and how it ships with every install mode.
tags: [process, toolkit, install, cli]
timestamp: 2026-07-25
updated: 2026-12-30
dirty: true
---

# Command toolkit

## Summary

Workflow commands such as `/task`, `/pr`, `/fb`, `/god`, and `/revive` repeatedly
derive the same git state. The zero-dependency Node CLI `my-command-tools` owns
that deterministic work: state, repository gates, explicit-path commits, PRs,
and worktrees. Every verb returns **JSON on stdout**.

Judgment stays with the agent. The toolkit never decides whether a comment is
noise, what a PR description should say, or whether a failure is worth fixing.

## Verbs

| Verb | Answers |
|------|---------|
| `state` | branch, base, commits, tracked vs untracked changes, `hasWork` |
| `scope` | what a branch changed: the ref to diff, its commits, its files, and with `--diff` the hunks themselves |
| `verify` | which of the repo's gates ran and passed; bounded output only on failure |
| `app start\|stop` | boot this repo's app on an ephemeral port and stop it again, by recorded pid; `start --static <path>` serves changed pages read-only beside it, with no config |
| `browser session\|sweep` | the session name a verification round opens its browser under, and the reaping of the daemons an abandoned round left behind |
| `commit` | stage an explicit path list and commit, with guards |
| `pr` | push, then create or update the branch's PR; `--dry-run` prints what it would publish and publishes nothing |
| `prs view\|list\|checks` | read-only pull-request lookups; never writes |
| `evidence` | attach a PR's `verification` artifact to its current head, after a push `pr` did not make and before a merge; uploads nothing and always exits 0 |
| `worktree begin\|end\|reap\|list` | the isolated-workspace lifecycle, and which worktrees have outlived their branch |
| `shots dir\|record\|read\|prune` | where to capture before capturing, and what a verification loop did — driver tier, verdict, rounds — written beside the screenshots it took, read back across every run that recorded one, and aged out of the keep after 7 days |
| `bundle init\|sync-ignore\|where\|new\|save\|ls\|search\|gap\|gc\|serve` | a gitignored scratch folder as a vault: scaffold it, find this repo's vaults, list, search, create and save entries, log gaps, report what its one ignore file hides, and serve a read-only browser UI over every registered vault. See [bundle](../features/bundle.md) |
| `cleanup` | retire a merged branch's local and remote refs, judged against its PR |
| `identity` | which GitHub account this checkout's remote wants, and `--select` to switch to it |
| `stash write\|restore\|list` | `/cp`'s five-deep clipboard ring under `~/.claude`, and the clipboard sink |
| `trim` | which of `/trim`'s six gates are facts about the session, and which are left for the agent |
| `judge` | what one versioned question set says about one state file — printed, and acted on by nothing |
| `jev-record start\|stop\|serve\|read\|label` | a loopback proxy between a caller and the System One endpoint, the whole of each exchange written down outside the Jev client, and `/ab`'s labelled trials in the same keep |
| `sandbox init\|reset\|status\|destroy` | the two private GitHub repos `/ab` arms run against, generated from the fixture template, cloned, and reset to a named scenario |
| `ab-diff` | one `/ab` arm's full diff for the blind judge: three-dot ranges joined in order, `--no-prefix`, and every name that would reveal the arm redacted |
| `claims record\|end` | a draft report beside a record of what the run's calls did and returned, for the agent that checks its claims |
| `deploy-check` | whether the deploy a merged PR started has passed, failed or been replaced, with a time limit counted from the merge |
| `observer request\|watch\|freeze\|follow\|steer\|note\|facts\|save\|card\|report\|mine` | one run cut out of a Claude Code transcript for `/observer`, or followed and steered while a worker does it: its request, a frozen rubric, the facts a grader needs, a scorecard whose every quote was found, a report card page, the counts across all graded runs, and the user's own answers |
| `workflow` | the repo's workflow contract, read from a never-committed file in the git common dir before the repo's own, and with `--spec` one spec folder's open clarifications, task progress and branch |
| `doctor` | where the toolkit resolved from, what's on PATH, which clone it tracks, and which external tools this device has |

`app` is the one verb that starts something and leaves it running. `verify` runs the
repo's gates and returns; a closed-loop check needs the repo's *app*, answering on a
port, for as long as the round takes. It records the pid and port at `start` because
argv is not reliable evidence: `worktree reap` finds a survivor by matching the
worktree path in its command line, which misses a dev server its own watcher re-exec'd
without that path — and under `/task --here` there is no worktree to scan at all.
`stop` reads the record, then sweeps the port for whatever the recorded pid handed
off to.

`state` collapses the rev-parse / status / log / diff opening volley into one call
and settles `/task`'s no-change gate with a single `hasWork` boolean.

`scope`, `prs`, `identity`, and `doctor.checkout` exist for a second reason beyond
call count: a probe with a name is never composed as the shell shape that gets
refused. `scope` replaces `$(git merge-base origin/main HEAD)`, `prs` replaces
`gh pr list … | jq …`, `identity` replaces
`GH_TOKEN="$(gh auth token --user <login>)" …`, and `doctor.checkout` replaces the
nest of three command substitutions `/sync` used to derive its clone path with. See
[Workflow gates](workflow-gates.md).

`stash` is the same move made for a shape no flag could fix. `/cp` step 3 prescribed
its five-deep ring rotation as a `for i in 3 2 1` loop composing `$((i + 1))` paths.
Every path in it was under `~/.claude`, so the snippet carried no git operation and no
repo-relative write — and it was refused every run regardless, because a
worktree-isolated session cannot resolve a loop-computed path by reading it and `/cp`
is usually invoked from inside a worktree. **The fix is the name, not the paths**: an
inline snippet is a different string every time and can never be allowlisted, while
`Bash(my-command-tools:*)` already is, so the rotation became a verb that a gate reads
in one token. It takes the entry as `--content-file <path>` for the reason
`commit --message-file` does, keeps the ring under `$CLAUDE_CONFIG_DIR` (or
`~/.claude`) and nowhere else, and owns the platform detection — the stash is written
everywhere, only the clipboard sink varies. A slot holding nothing is reported rather
than copied, since clearing the clipboard is worse than leaving it.

The same reasoning gives `commit` and `pr` their file forms. `--message-file <path>`
and `--body-file <path>` are what the usage strings advertise, because the multi-line
alternative is a heredoc and a heredoc composing a file is refused wholesale inside a
worktree — the shape those two verbs are called from most. The file pairs with the
tool that refusal already names: write the prose to a path, pass the path. `--message -`
and `--body -` still read stdin, but the usage strings no longer offer them as a route:
the gate refuses that form on sight, so a usage string that advertised it was prose
prescribing the exact call the gate then refused, and three recorded sessions spent a
turn each on the round trip. What the toolkit prints and what the gate does now say the
same thing.

`scope --diff` returns that branch's diff **content** in the same call, split into
`diff.committed` and `diff.workingTree` and annotated per line — `<sign><line number>\t<text>`,
the number being the line's own file. That closes the loop the verb previously left open:
`scope` handed back `files`, and the caller then went and diffed, once per path. There is
nothing left to fetch, so the per-path loop has no remaining excuse. Output is capped by
`--diff-limit` (200,000 characters by default) and a file past the cap is named in
`diff.omitted` rather than cut in half, since a truncated hunk reads as a complete one.

There is deliberately no comment-scoping verb. `/clean` needs the surrounding
branch diff to judge comments; pre-filtering would remove that context.

`trim` and `judge` split one command's rubric along the line the Summary above
draws. Four of `/trim`'s six gates are facts about the session — C1's
returned-calls half, C3, N1's repeat arithmetic, N2 — so `trim` computes them from
the transcript machinery in `src/hooks/lib/` and reports C2, N3 and the judgement
clauses inside the other gates as `unknown` or `residual` rather than guessing.
Its `verdict` is deliberately `null`: six gates decide TRIM or CONTINUE and two of
them are not the toolkit's to answer. It needs no key, makes no network call, and
has no fail-open path, because a computation that cannot be wrong has nothing to
fail open from. [ADR 0007](../adrs/0007-deterministic-trim-gates-stay-a-facts-verb.md)
records why those four never reach a classifier.

`judge` is the one verb that prints a **judgement** rather than a fact. Every
other verb here answers something the repository or the device already knows;
this one sends conversation-derived state to a third party and reports what came
back. That is why it is gated twice and off by default, and why `--dry-run` prints
the exact body before anything leaves. **Its answers currently decide nothing** —
it is wired into no command, `acted` is fixed `false` on every path, and the eval
that would have justified promoting any of it returned *no*. So the Summary's rule
still holds in full: judgment stays with the agent, and this verb adds a reading
rather than a decision. See [judge-verb](../features/judge-verb.md) and
[ADR 0014](../adrs/0014-the-eval-returned-no.md).

`worktree begin` creates a branch by default (`/task`) or, with `--existing`,
checks one out (`/fb --target`, `/review`, `/revive`, `/merge-deps`). It refuses
an existing branch without that flag and refuses `--base` with it, preventing a
fresh branch from abandoning existing commits. `--adopt` creates nothing: it
reports the checkout that already holds the branch, wherever another tool put
it, with the same `shotsDir` and bootstrap a fresh one gets. That is how a run
inside T3 Code works in its thread's worktree ([Running inside T3
Code](t3-host.md)). Otherwise it places the checkout under
`.claude/worktrees/` unless `--host codex|copilot` (or `MY_COMMAND_HOST`) names
`.codex/` or `.copilot/` instead; the Copilot CLI skills pass `--host copilot`.
That directory is always in the repo's **main checkout**, the parent of the shared
git dir, wherever `begin` runs from. A run started inside another worktree, such as a
T3 Code thread's or a subagent's, gets a sibling rather than a worktree nested inside
its own, which that worktree's removal would take with it. A bare repo has no main
checkout, so there the current root stands in. `end`, `reap` and `--adopt` find
worktrees through `git worktree list`, so they reach a worktree wherever it sits.

`begin` and `end` also bracket the branch's **screenshots**. `begin` reports
`shotsDir` — `~/.my-command/shots/<repo>/<branch>/run-N/`, this run's own directory
in the device-wide keep, as an absolute path — and creates it on both the
created-branch and the `--existing` path. **It is outside the checkout**, which is
what makes a screenshot survive a teardown that never calls `end`: `ExitWorktree`
with `discard_changes`, which is what `/pr` documents for a worktree it owns, and a
bare `git worktree remove` both took the images with them while they lived inside.
The run number is claimed by creating the directory, so two runs racing for it
cannot both believe they took it.

`end` sweeps anything a tool still wrote to the checkout's `.my-command/shots/`
into a **fresh** run directory — they are some other run's images, and this run's
notes do not describe them — reporting it as `shotsMigrated` and the branch's keep
as `shotsKept`. `<repo>` is read from the *common* git dir, not from the caller's
cwd, because `end` is routinely called from inside a worktree whose basename is the
worktree's rather than the repo's. **A slashed branch becomes nested directories,
one per segment** — `feat/a/b` keeps as `…/feat/a/b/run-N/` — not one
flattened name. Git's ref namespace already forbids a branch existing both as a ref
and as another branch's directory prefix, so nesting cannot collide, whereas
flattening would put `feat/a-b` and `feat-a/b` in the same place. Every segment is
still sanitized to `[A-Za-z0-9._-]` before it is joined, since a keep path built
from a branch name is not the place to trust git's own ref rules.

A filename a previous run already kept is no longer a case to handle: that run's
images are in its own directory, so nothing collides and nothing is renamed. The
suffixing that used to answer it — `home.png`, then `home-2.png` — is gone with the
ambiguity it created, since the note still named `home.png` and captioned whichever
image was asked about first. What the sweep does still survive is a rename across
filesystems, which fails outright with `EXDEV` when the home directory and the
worktree sit on different volumes (copy-then-delete, the same move by a slower
route). An absent or empty directory is not a failure: most branches capture
nothing, and that reports `shotsKept: null`.

`--drop-shots` deletes this worktree's run directories as well as anything left in
the checkout, reporting `shotsDropped: true` and `shotsKept: null` — the flag's
effect, not a count. Reaching into the keep is the point: by then that is where the
screenshots are. `MY_COMMAND_SHOTS_DIR` overrides the keep root, which is how the
tests exercise all of this for real without writing into a developer's home
directory.

`shots record` writes the second thing that lives in that directory: `verdict.json`, naming
the driver tier a verification loop ran, the verdict it reached, the round count, and the
verifier's read-back of each screenshot: one `--shot "<file> | <label> | <sentence>"` per
image and one `--gap <text>` per thing the round could not prove, or the verifier's replies
whole as `--saw-file <path>`, whose `saw:` and `gap:` lines are taken as written. `pr` renders
those into the screenshot cells and the closing "What these shots do not prove" section
rather than writing anything of its own. **An image with no line is refused, not recorded**:
the verb writes nothing, leaves the run open, and lists each such image by absolute path under
`undescribed`. `shots describe` adds a line to a run already recorded, and `pr` publishes no
screenshots while one is missing, listing them under `shotsUnlabelled`. The record also keeps
`commit`, the full id of `HEAD`, with `dirty: true` when the checkout had uncommitted or untracked files. It
refuses a tier or verdict outside `mycommand-verifier`'s own vocabulary rather than storing
a typo, since a misspelled tier would record fine and silently withhold the screenshots
later. Recording also **closes the run**, so a second loop in the same workspace — routine
under `--here` — opens its own directory rather than writing over the first loop's verdict.
The write itself stays unconditional, which the per-run directory is what makes safe.
`/verify` Step 6 and `/task` Step 2.6 call it on every ending, green or not.
`record` counts only images inside its run directory, so a caller who captured somewhere
else passes `--dir <path>`: the verb copies that directory's images into the run before
writing, reports them under `adopted`, and refuses an earlier run's directory in the keep,
whose images were published with that run. With no `--dir`, a record that counts no image
but carries `--shot` notes returns a `hint` saying so. `shots dir` answers the question
before capture instead: it opens this workspace's run directory if none is open and reports
it as `shotsDir`, which is how `--here` and `/artifact`, with no `worktree begin` result in
hand, find it.
`shots read` reports the record and the images together, each image named for the run it
came from. It also breaks the branch down into `runs`, one entry per run directory, newest
first by the newest file in it, each carrying that run's tier, verdict, absolute directory,
whether a workspace is still writing into it, and every image by absolute path with the label
and sentence **its own** run recorded. `baseline` names the one a fresh round compares
against: the newest entry that is neither still open nor empty of screenshots, or null on a
branch nobody has verified before. Resolving it here rather than in each command means no
caller has to work out which of `runs` is its own.

`pr` closes that loop at the other end. A branch whose recorded tier is a **browser**, or
`http` with at least one `saw:` read-back
([ADR 0035](../adrs/0035-the-http-tier-publishes-rendered-exchange-evidence.md)), gets
its screenshots — read from every run directory in the keep, and from a workspace's
`.my-command/shots/` as a fallback, the workspace winning a bare collision — published: before/after pairs as a
table with one row per view, everything unpaired as a two-column grid, and a lone shot as
a one-column table. Every cell is a bold label, the image, then one sentence, in that order,
and the recorded gaps follow them.

**The gate is that recorded tier and not the shape of the diff**, which is a correction of
the first version. Gating on changed paths withheld exactly the evidence that mattered
most: a backend change proven in a browser through a dynamic frontend that needed no edit
had no frontend file in its diff, so its screenshots were dropped, while a frontend diff
nobody exercised would have attached whatever stale images the keep still held. The tier is
the fact the glob was guessing at, and `/verify` is the one component that knows it. The
verdict is reported and never gates: a `red` loop's screenshots are the ones a reviewer
most needs. The silent paths stay silent — no screenshots, `static`, and an `http` run
with no read-back each attach nothing and report nothing. An `http` caption says its images
were rendered from recorded HTTP exchanges and were not loaded in a browser. `--no-shots` switches it off, and `shotsWarning` is
reserved for what genuinely could not be published: images sitting beside no record at all,
a comment `gh` refused, or the overflow past one comment's file limit.

**They go out as one Markdown pull request artifact named `verification`**
([ADR 0037](../adrs/0037-verification-evidence-is-a-pull-request-artifact.md),
[ADR 0038](../adrs/0038-the-verification-artifact-follows-the-pull-request-head.md)), through
`gh pr-artifact publish <n> --name verification --body-file <path> --commit <oid> --attach <file>`.
`<oid>` is the PR's head as GitHub reports it. `lib/pr-artifact.mjs` owns this route:

- The document carries `<!-- my-command-verification <digest> -->`, over its words and its files.
  `pr` lists the PR's artifacts with `commit_oid=all` first, since the default list hides a
  version whose commit is not the PR head, and uploads nothing when the digest is there.
- **The verified commit is stated in words, not by the association.** When the head is later, the
  document has one sentence ending in `<!-- my-command-verified-at -->`, and the body line says the
  same: the verified commit, the count from GitHub's compare endpoint, and the id of the head it
  counted to. The digest leaves that sentence out. A rebased-away commit gets no count.
- `evidence [<pr>]`, and `pr` on an unchanged or an evidence-free run, move the artifact with one
  `gh pr-artifact edit <n> <artifact> --commit <head> --body-file <path>`. The file is the document
  as GitHub has it with that sentence replaced, so the image URLs stay and nothing is attached.
  `evidence` works from GitHub alone. A failure is a `warning`, never an exit code or a comment.
- The artifact is read back from its endpoint and its images requested, as the comment's are.
- The PR body gets one line ending in `<!-- my-command-verification -->`. The verb finds the old
  line by that marker, so a re-run replaces it.
- `screenshots.via` is `artifact` with `artifact`, `commit`, `head`, `position` and `status`, or `comment` with
  `comment` and `fallback`.

**The fallback is an attachment comment**, for a missing extension, a record with no commit, or a
failed publish. One `gh pr comment
--body-file <path> --attach <file>` per run — up to `gh`'s 50 files, posted once the create
or edit above has yielded a PR number — uploads each file to GitHub's `user-attachments`
CDN, which serves under the reader's own credential and so renders on a private repository
too. The body and `--attach` carry the same absolute path deliberately: `gh` rewrites an
`![alt](<path>)` reference in place only where the string matches byte for byte, and
otherwise appends the images to the end of the comment and leaves the reference broken.
Re-runs are idempotent through the `<!-- my-command-shots <digest> runs=<run,...> -->` marker,
which is looked up before posting: the same digest reuses the comment. Otherwise the comment
carries the latest run's shots only, links the newest comment covering none of that run's
shots as "Earlier captures: <url>" and keeps it, and replaces a comment that does cover it.
Every run's shots are merged into one comment only when no earlier comment exists.
When an earlier comment was linked, `screenshots.earlier` gives its URL.

A public repository used to embed the images in the body instead, from a `my-command-shots`
side branch linked over `raw.githubusercontent.com`, on the premise that no `user-attachments`
URL could be minted for a body written by a tool. Measured against `gh` 2.100.0 that premise
is false — `--attach` is on `pr create`, `pr edit`, `pr comment` and `issue comment` — so the
side branch, the content-addressed paths and the `gh repo view` privacy probe that chose
between the two are all gone. The body is still not used, for the other reason: `--attach`
mints a fresh URL per upload, which `pr`'s preserve-assets-by-`src` rule would accumulate
across runs.

The keep sits **after the reap and before the removal**. After, because a process
still writing screenshots would otherwise race the move; before, because once the
directory is gone there is nothing left to keep. It is also past `end`'s refusals,
so a worktree that survives an unpushed-HEAD refusal keeps its screenshots with it
rather than having them relocated out from under live work.

Ahead of the reap, `end` runs the repo's own teardown: the optional `stop` field of the
worktree's run contract (`scripts/bootstrap-worktree.sh --print-verify-contract`), as
`bash -c <stop>` from inside the worktree, with a 120-second ceiling. The reap only finds
processes by argv path. It cannot release a port reservation, a service registration
outside the checkout, or anything else the repo's own script knows about. The contract
is read from the worktree rather than the main checkout, because the branch may add or
change it. The result is reported as `stopped: {command, ok, code, output?}`, or `null`
when the contract declares no `stop`. A failing `stop` is reported and does not block
the removal, since the reap still runs after it. `--no-stop` skips it. `--no-reap` skips
it too, because a caller keeping a survivor on purpose does not want the repo's script
to stop it.

`worktree list` reports each worktree as `root`, `path`, `branch`, `head`, and
`reclaimable` — the last being `true` when that branch is already an ancestor of
`origin/<default-branch>`, so removing the worktree loses nothing. Nothing previously
answered that question, and the manual alternative is a `git merge-base --is-ancestor`
per worktree. The comparison ref is reported once as `comparedWith`, and `reclaimable`
is `null` rather than `false` wherever it could not be judged — a detached worktree,
which has no branch whose merge could be read, a branch ref git can no longer resolve,
and every entry when `origin/<default>` is absent locally. Only git's exit 1 counts as a
real "not merged"; any other exit is a failure to judge. That distinction is the point
of the tri-state: `false` everywhere
would read as "all live work" when the truth is "fetch first". The default branch is
always `false`, never `true`, even though it is trivially its own ancestor — reporting
it reclaimable would contradict the guard that refuses to target it.

The verb stays **offline**: it reads the remote-tracking ref already on disk rather than
fetching, so `list` remains a cheap local lookup and its answer is as fresh as the last
fetch (`begin` fetches). There is deliberately **no size field**. `du` overstates a
worktree severalfold on APFS because pnpm clones package files from its store rather
than copying them — a measured install producing a 197 MB tree cost 0 MB of real disk —
so apparent size measures the store, not what removing the worktree would return. The
reclaim signal is the merged branch.

`cleanup` covers the state a worktree teardown leaves behind: the branch itself,
after its PR merged. Both halves of that had been failing for reasons the merge
method makes predictable. `git branch -d` consults history alone, so a squash
merge — one commit on the target with none of the branch's own — reads as unmerged
and the deletion is refused; and GitHub's auto-delete setting takes the remote ref
at merge time, so a `git push <remote> --delete` afterwards fails on a ref that is
already gone. Neither is a question git can answer, which is why the verb asks the
**PR** instead: a merged PR for that head is the evidence that the commits landed,
and `git ls-remote --heads` is the evidence the remote ref is still there to
delete. So a squash-merged branch is deleted and reported as `squash-merged` with
its PR number, an auto-deleted remote is reported `already-absent` with `pass:
true`, and the only refusal left is `not-merged` — no merged PR and no containing
history, which is the one case where the commits really do exist nowhere else.
A branch whose tip is already on the remote's default branch, or on the one `--base` names,
is deleted as `merged` without a PR, even when HEAD is behind. An empty branch `/task` never
pushed is the usual case.
A branch a worktree still holds is refused as `checked-out`, naming the path.
`--keep-local` and `--keep-remote` each skip their half.

### `jev-record`

`jev-record` is the counterpart to `judge`, and it exists because the client both
verbs sit on cannot report on itself. `src/toolkit/lib/jev.mjs` never throws: no key,
a refused key, a 422, a timeout and an unreadable body all resolve to a result whose
answer map is empty, which
[ADR 0013](../adrs/0013-the-eval-bar-is-pre-registered.md) fixes as the layer's
contract. The cost is that a 401, a 422, and a model that answered 7 of 125 questions
are one observation at the call site — so a call that failed silently reaches an eval
as a verdict. Recording has to happen outside the client, and it does: `jev.mjs` is
unchanged, because `ask()` already takes an `endpoint`, so pointing Jev at the proxy
is `ask({ endpoint: <the proxy url> })` and nothing else.

`start` spawns the proxy detached and prints a URL that already answers. `stop`
signals it, so it writes its closing session file rather than being killed mid-record.
`serve` is the foreground form `start` spawns, bounded by `--exchanges` or `--idle`.
`read` reports a session — one summary line per exchange, or the records whole under
`--full`.

The proxy binds loopback only, forwards each request untouched, relays each response
untouched, and **synthesises nothing**. It does not parse a question set, read an
answer, or retry a 429. An upstream that never answered is recorded as `status: null`
with an `error` and relayed as a 502, because an invented empty answer map would be
the exact lie the verb exists to expose.

**Neither judgement gate applies here, deliberately.** `--judge` and
`MY_COMMAND_JUDGE=1` gate *asking Jev a question* — sending conversation-derived state
to a third party, per
[ADR 0009](../adrs/0009-conversation-derived-state-leaves-the-device.md). This verb
asks nothing: it forwards what a caller already decided to send, and with no caller it
sends nothing at all. It is wired into no command, and nothing is promoted by its
existence ([ADR 0008](../adrs/0008-no-question-set-acts-in-this-campaign.md)).

**The key is forwarded and never written.** It is read from `TYPESAFE_API_KEY` in the
environment and nowhere else, supplied on the upstream request only when the caller
sent no `Authorization` of its own, and redacted out of every record twice over: by
header name, and by a literal scan of each decoded body — the second being what
catches an endpoint echoing a rejected key back inside its 401. `package.json` ships
`src`, so a key written into a file here is a key published to npm.

#### The on-disk record format

Two readers parse these files and neither can ask: an eval harness in this repo, and
an ingest pass in a separate repository. The layout and every field are therefore
stated here rather than only in the writer.

Records land outside any checkout, under `MY_COMMAND_JEV_RECORD_DIR` when it is set
and `~/.my-command/jev-record/` otherwise:

```text
~/.my-command/jev-record/
  20260917T143012-4f2a1b/   one proxy run: UTC to the second, then six characters of entropy
    session.json            what that run was
    serve.log               the detached child's output; written by `start`, absent under `serve`
    000001.json             one exchange, zero-padded to six digits
    000002.json             numbered in call order, so the sorted listing is the order
```

Every file is UTF-8 JSON, pretty-printed with a trailing newline (`serve.log` is plain
text). A field is always present: absence is `null`, never a missing key. `v` is the
format version and is `1`; a reader that does not recognise `v` should skip the record
rather than guess at it.

`session.json`:

| Field | Type | What it is |
|---|---|---|
| `v` | number | Format version. `1`. |
| `session` | string | The directory's own name. |
| `startedAt` | string | ISO 8601 UTC, when the run opened. |
| `endedAt` | string | ISO 8601 UTC. Written on a clean stop; absent if the proxy was killed. |
| `endpoint` | string | The upstream every exchange in this run was forwarded to. |
| `pid` | number \| null | The serving process. `null` until it is spawned. |
| `host` | string | Always `127.0.0.1`. |
| `port` | number \| null | `null` until the server is listening — a port here is the readiness signal. |
| `url` | string \| null | What to pass as `ask({ endpoint })`. |
| `health` | string | GET this for `{ok, session, dir, endpoint, recorded}`. Never recorded. |
| `recorded` | number | Exchanges written. Present on a clean stop; count the files otherwise. |

Each `NNNNNN.json`:

| Field | Type | What it is |
|---|---|---|
| `v` | number | Format version. `1`. |
| `id` | number | Sequence within the session, matching the filename. |
| `session` | string | The session this belongs to. |
| `startedAt` | string | ISO 8601 UTC, when the proxy received the request. |
| `endedAt` | string | ISO 8601 UTC, when the upstream settled or failed. |
| `durationMs` | number | `endedAt` minus `startedAt`. |
| `endpoint` | string | Where it was forwarded. |
| `request` | object | Below. |
| `response` | object | Below. |

`request`:

| Field | Type | What it is |
|---|---|---|
| `method` | string | `POST` for every Jev call. |
| `path` | string | The path on the **proxy**, which a caller may have varied. |
| `headers` | object of string to string | Lowercased. A credential header reads `<redacted>`. |
| `bytes` | number | Byte length of the body as received. |
| `model` | string \| null | `body.model`. |
| `state` | JSON value \| null | `body.state` verbatim, redacted. A string, object or array. |
| `questions` | object \| null | The outgoing question map verbatim, keyed as the caller keyed it. |
| `questionCount` | number | `questions`' key count. `0` when there was no map. |
| `questionIds` | array of string | Those keys, in order. |
| `body` | JSON value \| null | The whole decoded body, redacted. `null` when the body was not JSON. |
| `bodyText` | string \| null | The raw text, **only** when the body was not JSON. Never both this and `body`. |

`response`:

| Field | Type | What it is |
|---|---|---|
| `status` | number \| null | The HTTP status. `null` means no HTTP response arrived at all. |
| `ok` | boolean | `status` is 2xx. |
| `headers` | object of string to string | Lowercased, redacted the same way. |
| `bytes` | number | Byte length of the response body. |
| `answers` | object \| null | The answer map verbatim, keyed as the questions were. |
| `answerCount` | number | `answers`' key count. |
| `answeredIds` | array of string | Those keys. |
| `unansweredIds` | array of string | `questionIds` minus `answeredIds`. The 7-of-125 signal, named rather than left to be derived. |
| `usage` | `{input_tokens, output_tokens}` \| null | Both numbers. `null` when the response reported none — an unknown cost is never written as zeroes, so a total across records never sums a guess. |
| `body` | JSON value \| null | The decoded body, redacted. Where a JSON 401 or 422 error lands, whole. |
| `bodyText` | string \| null | The raw text, only when the body was not JSON. Where a prose error body lands. |
| `error` | `{name, message}` \| null | A transport failure: DNS, a refused connection, a timeout. Both strings. Non-`null` exactly when `status` is `null`. |

The counts are conveniences over the maps beside them rather than a replacement for
them. `questions` and `answers` are written in full on every record, so a reader that
distrusts the recorder's arithmetic can recount from the file.

#### A labelled `/ab` trial

`jev-record label --file <path>` writes one [/ab](../features/ab.md) trial into the
same keep, as a session of its own. The labelled corpus then lives in one store rather
than two. A trial is not an exchange, since nothing crossed the wire. So its
`session.json` carries `kind: "ab"` with `startedAt`, `endedAt` and `recorded: 1`, and
its one record, `000001.json`, has a shape of its own. A reader that only wants exchanges
skips any record whose `kind` is `"ab"`.

| Field | Type | What it is |
|---|---|---|
| `v` | number | Format version. `1`. |
| `id` | number | Always `1`. |
| `session` | string | The session this belongs to. |
| `kind` | string | `"ab"`. |
| `recordedAt` | string | ISO 8601 UTC. |
| `trial` | object | The trial file verbatim: `command`, `args`, `fixture`, `rubric`, `versions.a\|b`, `runs.a\|b`, `judge`, `pick`. |
| `label` | object | `{pick, by: "human", agreesWithJudge}`. `pick` is `a`, `b` or `tie`. |

The verb refuses a trial that names no `versions.a.ref` or `versions.b.ref`, or whose
`pick` or `judge.verdict` is not `a`, `b` or `tie`. `read` summarises a trial as
`{id, kind, recordedAt, command, pick, judge}`.

### `sandbox`

`sandbox` gives each [/ab](../features/ab.md) arm a real GitHub repo of its own, so a
command that opens PRs, merges, or edits docs acts on GitHub state the other arm cannot see.
Arm `a` gets `<owner>/my-command-ab-a` and arm `b` gets `<owner>/my-command-ab-b`. Both are
private repos generated from a template repo you supply, and each is cloned to
`~/.my-command/ab/sandboxes/<arm>/`. `--name-a` and `--name-b` override the repo names.

**Each setting resolves from a flag, then an env var, then `~/.my-command/ab/config.json`,
then a built-in fallback:**

| Setting | Flag | Env var | Config key | Fallback |
|---|---|---|---|---|
| Template | `--template <owner/name>` | `MY_COMMAND_AB_TEMPLATE` | `template` | none |
| Owner | `--owner <login>` | `MY_COMMAND_AB_OWNER` | `owner` | the active gh login (`gh api user --jq .login`) |
| Clone root | `--root <dir>` | `MY_COMMAND_SANDBOX_ROOT` | `root` | `~/.my-command/ab/sandboxes` |
| SSH host | `--git-host <host>` | `MY_COMMAND_GIT_HOST` | `gitHost` | `github.com` |

The config file is optional and holds any of those four keys, each a non-empty string:

```json
{ "template": "<owner>/<template-repo>", "owner": "<owner>", "gitHost": "github-personal", "root": "/Users/<you>/ab-sandboxes" }
```

`root` is used as written, so give an absolute path; `~` is not expanded. A missing file is the same as an empty one. A file that is not a JSON object, or sets a key
to anything but a non-empty string, fails the verb and names the file. `/ab-bootstrap` writes
this file.

There is no default template. `init`, and `reset` without a fixture remote, fail with a usage
error naming the flag, the env var and the config file when none sets one. `status` and
`destroy` never read it.

The owner fallback is refused when `gh auth status --hostname github.com` lists more than one
account. With two logins, the active one is whichever was switched to last, so the
sandboxes could land under the wrong account. Pass `--owner` or set `owner` in the config
file instead. The report carries `owner` and `ownerSource`, which is `flag`, `env`, `config`
or `gh-login`.

**A template must carry `scripts/reset-scenario.sh`.** `reset` calls it with `--scenario
<name> --repo <owner/name> --clone <path> --fixture-remote <url>`, plus `--dry-run` when
given, and reads one JSON object from its stdout:
`{scenario, repo, mainSha, dryRun, source, prs: [{number, url, head, base}]}`. The script in
your template is the source of truth for what each scenario does. A template may also
carry the synthetic claude-proxy store at `fixtures/claude-proxy-store/`; see `env` below.

| Subcommand | Does |
|---|---|
| `init` | `gh repo create <owner>/<name> --template <template> --private --include-all-branches` for a repo `gh repo view` cannot find, then `git clone` for a clone path that is empty. An existing repo or clone is reused. A clone path holding something else, or a clone of another repo, is refused. |
| `reset --scenario <name> [--dry-run]` | `git fetch` in each clone, then that clone's own `scripts/reset-scenario.sh --scenario <name> --repo <owner/name> --clone <path> --fixture-remote <url>`. Each arm's report carries the script's JSON under `reset`. |
| `status` | Both sandboxes as they stand. Calls `gh repo view` and reads the clone; creates, fetches, and deletes nothing. |
| `destroy --yes` | `gh repo delete` for each repo that exists, then removes its clone. Refused without `--yes` before any call is made. |

Every `gh` call, and the reset script, runs under the owner's token when the device is
logged in as the owner (`gh auth token --user <owner>`), so another active account cannot
misread a private sandbox as absent. The report names which identity was used.

**Clone URLs go over SSH through a configurable host:** `git@<host>:<owner>/<name>.git`,
where `<host>` resolves as the table above shows. On a device
where plain `github.com` authenticates as a different account, set it to the `~/.ssh/config`
alias for the owner's key, for example `MY_COMMAND_GIT_HOST=github-personal`. The reset's
fixture remote is `--fixture-remote`, then `FIXTURE_REMOTE`, then the template over the same
host.

`gh repo delete` needs the `delete_repo` scope. When the owner's login lacks it, `destroy`
fails with `missingScope: "delete_repo"` and names the `gh auth refresh` command for the user
to run. It never runs that command itself, and it keeps the clone of a repo it could not
delete.

Each sandbox reports `arm`, `nameWithOwner`, `url`, `clone`, `cloneUrl`, `defaultBranch`,
`repo` (`present`/`absent`), `local` (the clone's state, origin and branch), and `env`, the
variables an arm exports:

- `CLAUDE_PROXY_STORE`: `<clone>/fixtures/claude-proxy-store/logs/sessions`, the template's
  synthetic store.
- `LOG_DIR`: that store's parent, which the claude-proxy `suggestions` CLI reads.

Both are set only when `<clone>/fixtures/claude-proxy-store/` exists. A clone from a
template without that directory reports `env: {}` and a `warning` saying the template has
no synthetic store, so an arm never exports a path that does not exist.

`/ab --scenario <name>` is the caller. It runs `status`, then `init` when either sandbox is
missing, then `reset --scenario <name>` before dispatch and again after the user's pick, and
hands each arm its sandbox's `clone`, `env` and `nameWithOwner`. It never calls `destroy`.

### `ab-diff`

`ab-diff --range <from>...<to> [--range …] [--redact <text>]… [--out <file>]` writes one
`/ab` arm's full diff for the blind judge. Each range is a three-dot range, so it reads what
`<to>` changed since its merge base with `<from>`. A worktree-mode arm has one range,
`<fixture sha>...HEAD`. A scenario-mode arm has what it merged,
`<start sha>...origin/<default>`, plus one range per PR it left open. Parts are joined in
order under a `# part <i> of <n>` line when there is more than one.

The diff runs with `--no-prefix`, so the `a/` and `b/` path prefixes git writes by default
never reach a judge comparing arm A with arm B. Every `--redact` string, longest first, is
replaced with `<redacted>` in the diff and in the reported paths. The report carries `files`
(`path`, `added`, `deleted`), `bytes`, `redactions`, and either `diff` or, under `--out`,
`path`. A range that is not `<from>...<to>` is a usage error.

### `observer`

`observer request --session <id|path>` finds one command run in a transcript and saves its
request, printing nothing about the result. `observer freeze` hashes the rubric, `observer
facts` extracts the run into a grade folder, and `observer save` checks the grader's reply and
writes `scorecard.json` and `scorecard.md`. `save` returns `pass: false` with `problems` and
writes nothing while a quote cannot be found. `observer card` turns the saved scorecard into
`report-card.html` and reports its `page`, `overall` letter and `letters`.

For `/observer <command>`, `observer watch` opens a run from the command the user typed and `freeze`
returns the worker's `brief`, and `guard`: whether the hooks can stop a destructive command in it. `observer follow` blocks until the worker reaches a new point, and
reports `new`, `failed` and `state` (`working`, `returned`, `idle`, `silent`). Without
`--watch` it adds `did`, `steering` and `left`, and `observer steer` logs a message to the worker and
returns it as `send`. `observer note` keeps a change, an answer or a problem, and `facts` takes `--ended <how>`.

`observer report` counts what every scorecard says together and returns it as `text`. It writes
nothing. `observer mine` returns the questions for the user as `text`, and with `--save` takes the
answers from what the user typed and returns the comparison. The rules are in
[Observer grading](observer.md).

### `claims`

With `CODEX_THREAD_ID` and no Claude session, `claims record --report <file>` reads the matching
rollout in `$CODEX_HOME/sessions` (default `~/.codex/sessions`) from the workflow invocation.
Only linked child sessions contribute evidence. Missing results cannot establish success.

In Claude Code, `claims record --report <file>` finds the run whose call wrote that draft, in this session or one
of its agents, and writes a folder under `~/.my-command/claims/`: `draft.md` with numbered lines,
`record.md` with each call and its shortened result, `full-<agent>.md` with the whole calls, and
the rules. What an agent said along the way is left out. Its briefs, notices and results are
copied, labelled as no proof, and secrets are masked. A draft kept in `~/.my-command/claims/` is
removed once recorded. It prints the `brief` for the
checking agent. `--unit <agent id>` checks a run this session dispatched and uses its final message
as the draft. A text that only that run's brief holds works too, and a text that several hold is
refused with their ids. `--session` reads another session's run. `claims end --dir <folder>`
deletes the folder, and refuses any path `record` did not make. The rules are in
[Checking a run's claims and deploy](run-checks.md).

### `deploy-check`

`deploy-check --pr <number>` prints one `status` for the deploy of a merged PR: `passed`, `failed`,
`replaced`, `running`, `none` or `unknown`, with `live`, a `reason`, and the `failedStep` when there
is one. `--limit <seconds>` counts from the merge, 300 by default, and `0` reads once. `--workflow
<file>` names a deploy that no workflow, job or step name gives away. It only reads GitHub.

### Workflow contract

`workflow` lets one repository ask for a different shape of run without the commands
hardcoding it. The contract is read from the first of:

1. `<git common dir>/my-command/workflow.json`, reported as `localPath` whether or not
   it exists. It sits inside `.git`, so every worktree of the clone shares it and git
   never tracks it. A developer who follows a team's workflow alone writes this file,
   and nothing lands in the team's repository.
2. `scripts/bootstrap-worktree.sh --print-workflow-contract`, the repository's own.

With neither, `contract` is null and every command keeps its default. A local file that
is not a JSON object is an error rather than a silent fallback, since a typo there would
otherwise switch the workflow off without a word.

```json
{
  "spec": { "dir": "specs" },
  "branches": { "model": "stacked" },
  "review": { "format": "buckets" }
}
```

- `spec.dir` — where `NNN-slug/` spec folders live, `specs` when unset.
- `branches.model` — `stacked` makes `/task --spec` cut from the spec branch and point
  the PR at it, so the implementation PR cannot merge before the spec PR. `single` or
  unset keeps the default.
- `review.format` — `buckets` adds `/review`'s spec pass: intentional deviations,
  minor findings, and spec gaps.

`--spec <dir>` adds `spec`: `exists`, `files`, `clarifications` (open
`[NEEDS CLARIFICATION]` markers across `spec.md`, `plan.md` and `tasks.md`), `tasks`
(`open` and `done` checkbox counts, or null without a `tasks.md`), and `branch` with
`branchOnOrigin`. The branch is the one `spec.md` names on its `**Feature Branch**:`
line, else the folder name.

## Guards

These are the reason the plumbing is worth centralizing — each one encodes a
failure a workflow run has actually hit:

- `commit` refuses the default branch, and refuses `.` / `-A` / `--all`-style
  whole-tree staging. Paths are always explicit, so carryover files from a dirty
  checkout or a shared worktree stay put.
- `worktree end` refuses to remove a worktree with uncommitted changes, or whose HEAD
  isn't on `origin`, unless `--force`. Unpushed work is not discarded by accident. GitHub
  deletes the remote branch at merge, so HEAD also passes when it is exactly the final
  commit of the branch's merged PR, reported as `mergedPr`. A later commit, or a PR that
  cannot be read, still refuses. The toolkit's own untracked scratch, `.my-command/` and
  `.playwright-cli/`, is not a change, and is deleted before the removal.
- `worktree end` and `worktree reap` never stop the session they run in: this process, its
  ancestors, and any process that shares a process group with an ancestor. T3 Code starts an
  agent beside a watchdog that names the worktree and is the agent's child, so ancestry
  alone missed it. A shell call gets its own process group, so a dev server the session
  started is still stopped.
- `worktree begin` refuses an existing branch unless `--existing` is given, so a run
  that meant to check out someone's pushed work can never start a fresh branch over
  the top of it.
- `pr` only ever moves a PR *toward* draft — it never silently flips an existing
  draft to ready and puts it in front of reviewers early.
- `pr --dry-run` pushes nothing and writes nothing to GitHub. It prints the title,
  the body as it would be published, and `create` or `update`, and saves that
  preview as `pr-dry-run.json` in the worktree's own git directory. It reads `gh`
  only when origin already has the branch. A branch under `ab/` is always
  previewed, flag or not, so an `/ab` worktree-mode arm whose text forgets the flag
  still publishes nothing. The guard is scoped by where the repo lives: it never
  fires in a repo whose common git directory sits under the sandbox root
  (`MY_COMMAND_SANDBOX_ROOT`, then `root` in `~/.my-command/ab/config.json`, else
  `~/.my-command/ab/sandboxes`), because an
  `/ab --scenario` arm publishes into its sandbox repo for real. Repo identity by
  location covers a worktree an arm cuts from its clone, wherever that worktree
  sits, and needs no list of sandbox names. A sandbox made with `sandbox --root
  <dir>` is recognised only when that directory is exported as
  `MY_COMMAND_SANDBOX_ROOT` or set as the config file's `root`. `--dry-run` still previews inside a sandbox.
- `verify` returns no log at all for a passing gate and a bounded tail for a
  failing one, so callers stop hand-rolling `2>&1 | tail -12` and stop re-running a
  whole build because they guessed the window too small.
- `verify --background` detaches the run and hands back the wait rather than
  leaving the caller to invent one. It returns a `wait.tool` / `wait.input` pair
  that is a single backgrounded Bash call ending by itself once the verdict file
  is non-empty, the `result` path to read when its notice arrives, and the
  `verdict` path itself. That is the affordance the watched-condition gates were
  refusing without: a gate that says "you are already watching this" leaves a
  caller polling anyway unless something else does the waiting, and every
  recorded case of a run reading its own output file five times began with a
  refusal it had no replacement for.
- `verify --wait [<verdict>]` **is** the wait, in one call. `--background` hands
  back a *notified* wait — three calls, an armed watch, and a report to read
  afterwards — and a run with nothing else to do spent the interval reading that
  report instead: twenty times in one recorded session, fifteen in another, four
  announcements of "I will stop polling" each followed by another poll on the
  next turn, and two sessions that ended still inside the loop with the work
  unreported. `--wait` blocks until the detached run exits, then prints that
  run's whole report and exits on its verdict, so the answer is in the result of
  the call that did the waiting. `--background` now returns it ready to send
  under `wait.blocking` and `wait.blockingCall` (a foreground Bash call carrying
  `timeout: 600000`), the watched-condition denials name it, and
  `--wait-timeout <s>` bounds it at 570s by default — timing out reports the run
  as still going and never kills it. `wait.input` stays for a run that must
  remain free while the gates run.
- The report is written **atomically at exit, before the verdict file**, and both
  the usage text and the denials say so. That is what makes the polling provably
  futile rather than merely wasteful: until the run is over the report does not
  exist, so every early read returns the same nothing. A refusal that only says
  "stop polling" leaves a caller with a reason to try once more.
- `worktree begin` reports `workingRoot` — the same absolute path as `path`,
  named for what the caller does with it — and an `enterWorktree` line stating
  that entering it is not needed. `path` alone read as somewhere to move the
  session to: ten recorded runs answered it with `EnterWorktree` and took a
  refusal that was certain, because a dispatched run's working directory is
  already a repository root, which that tool declines. Each then worked by
  absolute path and finished fine.
- `stash write --consume` deletes the content file once its bytes are in the
  ring. `/cp` composes into one fixed path every run, so without it the file
  survives to the next run, whose `Write` lands on a path that session never read
  — which `Write` rejects. A recorded run hit that same rejection on that same
  file every time it ran. The flag removes the pre-existing file rather than
  asking every future run to remember to read it first.
- `commit` retries **once** on an unapproved signing prompt. The failed attempt wrote
  nothing, so re-issuing the same commit is the entire fix — and it is a fix nobody has
  to recall. Never a rewrite, never `--no-gpg-sign`, never a config change.
- `pr` resolves a `must be a collaborator` rejection itself: the same write under a
  token belonging to the repository owner, then over REST, whose endpoints accept the
  credential GraphQL refused. It reports the `identity` that worked. A wrong-identity
  condition with one known answer is not a caller's problem.
- `identity` answers the same question for the `gh` calls that are not `pr` — a
  `gh pr edit` appending to a description, a `gh api` write. It reads the owner off the
  remote rather than guessing a login, and `--select` runs the one plain
  `gh auth switch --user <owner>`. This device is logged in as two accounts, so the
  pick is per repository and it is not a judgment call.
- `prs` has no write path at all, so a read-only lookup can never be the thing that
  changes a PR.

## Device-wide resolution

A command or skill must reach the toolkit no matter how MyCommand was installed.
Roots are tried in order, first hit wins:

1. `$MY_COMMAND_TOOLKIT` — explicit override (development, testing).
2. `$CLAUDE_PLUGIN_ROOT/src/toolkit` — the plugin's own copy, used only where that
   variable is set. Claude Code 2.1.358 does not set it for a Bash call in a plugin
   command, so a plugin user runs the wizard's copy, root 3.
3. `<shim dir>/../toolkit` — the payload beside the shim itself. Shim-only: it is
   what lets an install under a relocated `CLAUDE_CONFIG_DIR`/`CODEX_HOME` run
   *its own* toolkit rather than falling through to another root's copy.
4. `${CLAUDE_CONFIG_DIR:-$HOME/.claude}/my-command/toolkit` — the device install
   the npx wizard writes, which is what personal-copy commands use.
5. `${CODEX_HOME:-$HOME/.codex}/my-command/toolkit` — the device install written
   with Codex Skills, which is what native `$skill` workflows use.

Root 3 is resolvable only from the shim's own location, so `paths.mjs` — and
therefore `doctor` — knows the four location-independent roots. The order lives in
exactly three places, each cross-referenced by comment:
`src/toolkit/bin/my-command-tools` (the shim), `src/toolkit/lib/paths.mjs` (what
`doctor` reports), and `installToolkit()` in `src/my-command.ts` (what writes roots
4 and 5). Changing one means changing all three.

## Reachable by name

Resolution answers "where is the toolkit"; it does not answer "can a command call
it". A command spells the call as a bare `my-command-tools` and declares it as
`allowed-tools: Bash(my-command-tools:*)`, so the shim has to be **on PATH** —
a fixed device path alone is invisible to a command. Absolute-path invocation is not
the workaround: it fails to match that permission rule, trading a missing command for
a prompt on every call.

So every install that places the shim also links it onto PATH, at
`<user bin dir>/my-command-tools` → `<device root>/bin/my-command-tools`:

- The link targets the **fixed shim path**, never one install's payload, so it keeps
  working when a later install replaces the toolkit underneath it.
- The directory is the first of `~/.local/bin`, `~/bin` **already on the user's
  PATH**. Both are user-owned, so linking needs no elevation.
- **No shell profile is ever edited.** Linking into a directory the user already has
  on PATH takes effect in the next shell with nothing to undo, where rewriting
  dotfiles guesses at the shell and leaves a mess behind. When neither candidate is on
  PATH, the installer prints the `export PATH=…` line instead of writing it.
- A real file already under that name belongs to something else and is left alone; a
  symlink is repointed, so a re-run is idempotent.

Without the link, commands silently fell back to unguarded hand-written
`git`/`gh`. `doctor.onPath` reports whether the bare call resolves to this
install's shim and gives the exact link command when it does not.

## Reported device facts

Alongside where it resolved from, `doctor` reports the external tools the verbs and the
workflow commands depend on. `node` is the running version; `git` and `gh` each report
`{available, version}`, `git` because every verb shells out to it and `gh` because only
`pr` and `prs` do — a device without `gh` still works for the rest.

`playwright` reports `{installed, version, source}`, and it is the one entry no verb uses.
It is there because a closed-loop check picks its driver tier from it, and that decision
needs a fact rather than a guess. Two probes run in order and the first to answer wins:

| `source` | Probe |
|---|---|
| `playwright-cli` | `playwright-cli --version` |
| `npx` | `npx --no-install playwright --version` |

Three properties are load-bearing, and each of them is a failure this field would
otherwise cause:

- **Non-installing.** `--no-install` is what keeps the second probe a probe: plain
  `npx playwright` fetches the package on a device that lacks it, so a read-only report
  would silently change the machine it was reporting on. Nothing here installs the CLI or
  downloads a browser.
- **Time-bounded.** Each probe is abandoned after 5s. `npx` reaches for a registry on a
  cold cache, and `doctor` is the verb a stuck device runs to find out what is wrong — it
  is the last thing that may hang.
- **Absence is a report, not a failure.** Neither probe resolving reads
  `{installed: false, version: null, source: null}` and `doctor` still exits 0. A missing
  binary, a non-zero exit, and a timeout are one answer: this did not resolve.

`scripts/install-marketplace-personal.sh` reads this field off `doctor --compact` rather
than re-probing, and when it is absent it **prints** the single global install command —
`npm i -g playwright` — for a human to run. It never runs it, never installs a browser,
and never fails on a device without Playwright. The probe order and that command live in
`src/toolkit/verbs/doctor.mjs` alone; `doctor.test.mjs` pins the installer's printed
command to the export so the two cannot drift.

`prArtifact` reports `{installed, version, hint}` for the `gh pr-artifact` extension, read from
`gh extension list`, which is local. `pr` publishes evidence with it and posts the screenshot
comment without it. `hint` is the install command when it is absent, and nothing here runs it.

Whether a *repository* has Playwright of its own is a separate question, asked by
[`/verify`](../features/verify.md) when it picks a tier. This field is about the device,
which is why it sits beside `node`, `git`, and `gh`.

### `browser` — the session lifecycle behind that fact

`doctor.playwright` says a browser is reachable. `browser` owns what happens once one is
opened, because `playwright-cli -s=<name>` starts a **persistent** `cliDaemon.js <name>` per
session name, each owning a Chrome tree of about ten processes. The daemon outlives the agent
that spawned it and reparents to PID 1. Ten of them measured on one device held 100 processes,
1.9 GB resident and 20.3 CPU-hours, and drove a 12-core machine's load average to 56.

Two halves, and the second only works because of the first:

- **`browser session --round <n>`** prints the name that round opens under:
  `mc-<branch-slug>-r<n>`, with the branch lowercased to `[a-z0-9-]` and capped at 32
  characters. It also prints the `open` and `close` commands spelled out. The name is
  deterministic in both directions — the round derives it without coordinating with anyone, and
  a later sweep recognises it without being told. The ad-hoc `verify`, `verify2`, `verify4`,
  `nexusverify` this replaces is the failure it exists to prevent: a teardown keyed to one name
  cannot catch its own predecessors.
- **`browser sweep`** closes every daemon older than `--older-than` minutes (default 60) whose
  session name matches that scheme, and reports the rest under `kept` with the reason — `not-ours`,
  `protected`, `too-young`. `--keep <session>` is repeatable, so a wave of concurrent runs can
  name its own live sessions and not reap its siblings; `--dry-run` reports without signalling.

The sweep runs **before** a round opens its browser rather than after it closes one, because the
leak happens precisely when a round dies before its own close. Teardown that depends on the
round finishing cannot clean up the case it exists for, so this half needs no cooperation from
the run that is already gone.

Three properties keep it from taking a browser someone is using:

- **Only this scheme is reaped.** `not-ours` covers every name the repo did not write, which is
  every session a human opened by hand. `playwright-cli close-all` is never used here or in any
  command — it would take them all.
- **A daemon is asked before it is signalled.** `playwright-cli -s=<name> close` takes the Chrome
  tree with it; SIGTERM, then SIGKILL two seconds later, is the fallback for one that ignored the
  ask, and it is sent to the whole process tree because signalling the daemon alone orphans ten
  Chrome processes rather than ending them.
- **An unreadable age counts as brand new.** A `ps` row whose elapsed time will not parse is
  never reaped; a sweep may not act on a guess.

Closing the session it opened is still the round's own job — `agents/mycommand-verifier.md`
carries that, on every exit path including the failed ones. The sweep is the backstop for the
rounds that never reach it, which is why both halves exist.

### `gitExcludes`

The workflow commands drop artifact directories — `.playwright-cli/` for a browser driver,
`.my-command/` for a run's scratch — inside whichever repository they happen to run in.
Those directories belong to the tooling, not to the project, so they are ignored **once
per device** in the user's global git excludes file. No repository's own `.gitignore` is
ever edited: a per-repo edit would surface as a stray diff in every repository a workflow
command had ever touched, in a file that repository's own contributors own.

`gitExcludes` is that arrangement reported rather than assumed:

| Field | What it answers |
|---|---|
| `configured` | whether `core.excludesFile` is set in the global git config at all |
| `path` | the file git effectively reads, `~` expanded |
| `exists` | whether that file is readable |
| `patterns` | a map from each pattern to whether the file declares it |
| `missing` | the patterns it does not |
| `complete` | `missing` being empty, as one answer |
| `hint` | the append command that closes a partial state, or `null` |

`patterns` and `missing` are why this is not a boolean. Half-written is the state that
actually happens — one pattern added by an older installer, the other not — and a bare
`false` would send a human to re-read a file that is most of the way there. The slashless
spelling counts as present, so someone who already wrote `.my-command` by hand is not
handed a near-duplicate; a commented-out line does not.

`configured` and `path` are separate because git reads that file whether or not the config
names it: with `core.excludesFile` unset, git still honors `$XDG_CONFIG_HOME/git/ignore`.
So `path` resolves to that default rather than to nothing, and a device whose default file
already holds both patterns reads `complete: true` with `configured: false` — which is the
truth, where a `null` path would have reported a file git is actively reading as absent.

`scripts/install-marketplace-personal.sh` is the only thing that writes. Where
`core.excludesFile` is unset it picks git's own XDG location —
`${XDG_CONFIG_HOME:-$HOME/.config}/git/ignore`, derived at run time, never a baked-in home
— sets the config to it, and creates the file. Where the file already exists it **appends
only the missing lines**, so the user's existing entries are neither rewritten nor
reordered, and a file with no trailing newline gets one before the append rather than
having its last entry joined to ours. Running it twice changes nothing the second time.
Every failure around this is swallowed: an unwritable git config or an uncreatable
excludes path prints one line to stderr and the install completes, because nothing here is
needed for a command to run.

The step runs first and is reachable on its own — `install-marketplace-personal.sh
--excludes-only` does the ignore and stops — so repairing a partial device ignore does not
mean reinstalling every command file.

## Shipping constraint

**The toolkit ships as raw `.mjs` under `src/toolkit/`, never as build output.**
A plugin install is a git clone with no build step, and `dist/` is gitignored — so
anything requiring compilation simply does not exist in plugin mode. Raw `.mjs` is
the only payload that reaches every supported install path:

| Install path | How the toolkit arrives |
|---|---|
| `claude plugin install` | in the clone, but nothing puts `my-command-tools` on PATH; the wizard's option 1 does |
| `npx github:llevasseur/my-command` | `installToolkit()` copies it to the selected Claude or Codex device root |
| `scripts/install-personal.sh` | symlinks the checkout, so `git pull` updates it |
| `scripts/install-codex-personal.sh` | symlinks the checkout into the Codex device root, so `git pull` updates it |
| `scripts/install-marketplace-personal.sh` | updates command files only; the initial wizard install supplies the toolkit |
| `npm i -g @llevasseur/my-command` | the `my-command-tools` bin runs `src/toolkit/cli.mjs` from the installed package |

The npm bin points at `cli.mjs` directly rather than at the shim: an npm-installed
package is self-contained, so it should run *its own* toolkit, where the shim would
hand off to whichever copy the device roots resolve to.

Type safety is not given up for this: `tsconfig.toolkit.json` typechecks the `.mjs`
with `allowJs` + `checkJs` + `noEmit`, run as `pnpm run check:toolkit`.

## Invariants

- **New verb ⇒ registered.** Every `src/toolkit/verbs/*.mjs` appears in `cli.mjs`'s
  `VERBS` registry, or it can never be invoked. Enforced by `check-commands.sh`.
- **The shim stays executable.** `src/toolkit/bin/my-command-tools` is what lands on
  PATH; a lost mode bit fails only at call time. Enforced by `check-commands.sh`.
- **All install modes place the toolkit.** `src/my-command.ts` calls
  `installToolkit()` for the Claude plugin, personal-command, and Codex Skills
  paths, so no workflow ships without its tooling. Enforced by
  `check-commands.sh`.
- **Placing it implies linking it.** `installToolkit()` calls `linkOnPath()`, so the
  shim it just placed is callable by name. Dropping the call reinstates the silent
  fallback above. Enforced by `check-commands.sh`.
- **Zero dependencies, Node 22+.** Stdlib only — the toolkit runs from a bare clone
  with nothing installed. Tests use the built-in `node --test` runner.
- **JSON out, exit code carries the verdict.** 0 success, 1 a failed gate or refused
  guard, 2 a usage error. A `pass: false` result exits 1. Usage errors are a distinct
  `UsageError` class precisely so that 2 is reachable — a missing required flag is the
  caller's mistake, not a verdict about the repo.

## Acceptance criteria

- [ ] `my-command-tools doctor` resolves from all four location-independent roots, reporting which won.
- [ ] `doctor` reports `onPath.reachable`, and on a device with no link reports
      `reachable: false` with the exact `ln -s` fix rather than looking healthy.
- [ ] Every verb returns parseable JSON on stdout and nothing else, on both its success
      and its failure path. (`--help` output is prose, by design.)
- [ ] `commit` refuses the default branch and refuses whole-tree staging.
- [ ] `worktree begin --existing` checks a branch out at its own tip; without the flag an
      existing branch is refused.
- [ ] `worktree begin --adopt` reports the checkout already holding the branch and creates
      nothing; with no such checkout it fails naming the branch.
- [ ] `worktree begin` run from inside another worktree places the new one under the main
      checkout, not inside the worktree it ran from.
- [ ] `worktree end` refuses a worktree with unpushed commits or uncommitted changes absent
      `--force`.
- [ ] `worktree end` removes a worktree whose remote branch is gone when HEAD is the final
      commit of its merged PR, and refuses when HEAD is any other commit or the PR cannot be
      read.
- [ ] `worktree end` leaves its own session and that session's process group running, and
      stops a dev server the session started.
- [ ] `worktree end` runs the run contract's `stop` inside the worktree before the reap,
      reports it as `stopped`, removes the worktree even when `stop` fails, and skips it
      under `--no-stop` and `--no-reap`.
- [ ] `worktree begin` reports `shotsDir` as `~/.my-command/shots/<repo>/<branch>/run-N/`
      and creates it, on the created-branch path and the `--existing` path alike, outside
      the checkout, and a second worktree on one branch gets its own run number.
- [ ] A screenshot in the keep survives a worktree removed without `worktree end`.
- [ ] `worktree end` sweeps anything left in the checkout's `.my-command/shots/` into a
      fresh run directory before the checkout is removed, reports it as `shotsMigrated`
      and the branch's keep as `shotsKept`, nests a slashed branch one directory per
      segment, and falls back to copy-then-delete when the rename crosses filesystems.
- [ ] Two runs that both photograph one filename keep both images and both read-backs,
      each note bound to its own run's image.
- [ ] `shots prune` ages out a stale run without taking a fresh run on the same branch.
- [ ] `shots read` reports `runs` newest first, each image carrying the label and sentence
      its own run recorded, and `baseline` naming the newest run that is neither still open
      nor empty of screenshots, or null where the branch has no earlier run.
- [ ] `worktree end` reports `shotsKept: null` rather than failing when the shots
      directory is empty or absent, and leaves the shots in place when it refuses to
      remove the worktree.
- [ ] `worktree end --drop-shots` deletes the shots and reports `shotsDropped: true` with
      `shotsKept: null`, writing nothing to the keep.
- [ ] `worktree list` marks a branch already merged into `origin/<default>` as
      `reclaimable: true`, live work as `false`, and the default branch as `false`;
      with no `origin/<default>` on disk it reports `comparedWith: null` and
      `reclaimable: null` rather than claiming nothing is reclaimable, and a branch
      ref git cannot resolve reads `null` rather than `false`.
- [ ] `cleanup` deletes a squash-merged branch git calls "not fully merged", reporting
      `squash-merged` with the PR number; refuses it as `not-merged` when no merged PR
      exists; reports an already-auto-deleted remote ref as `already-absent` with
      `pass: true`; and refuses a branch a worktree holds, naming the path.
- [ ] `verify --background` returns a `wait.input` that is one `run_in_background` Bash
      call, plus the `result` path to read once its notice arrives.
- [ ] `doctor` reports `playwright` as `{installed, version, source}` with `source` naming
      which probe answered; on a device with neither it reports
      `{installed: false, version: null, source: null}` and still exits 0, and no probe
      installs the CLI, downloads a browser, or outruns its 5s bound.
- [ ] `scripts/install-marketplace-personal.sh` prints `npm i -g playwright` when that
      field is absent, runs nothing, and exits 0 either way.
- [ ] `doctor` reports `prArtifact` as `{installed, version, hint}`, and installs nothing.
- [ ] `pr` publishes a branch's evidence to one `verification` artifact on the PR's head that
      names the recorded commit, uploads nothing on an unchanged re-run, and keeps exactly one verification line
      in the PR body; it posts the comment, with the reason, only when no artifact holds that
      run's evidence.
- [ ] `evidence` moves an artifact on an older commit to the head with no `--attach`, writes
      nothing when it is there, and on a failure warns, exits 0 and posts no comment.
- [ ] `doctor` reports `gitExcludes` with the resolved `path` of `core.excludesFile` and a
      `patterns` map naming which of `.playwright-cli/` and `.my-command/` that file
      declares, so a half-written state reads as one present and one `missing` rather than
      as a bare false; an unset `core.excludesFile` resolves `path` to git's own XDG
      default rather than to nothing, and `doctor` still exits 0.
- [ ] `scripts/install-marketplace-personal.sh` appends only the missing patterns to that
      file — setting `core.excludesFile` to `${XDG_CONFIG_HOME:-$HOME/.config}/git/ignore`
      and creating the file when it is unset — leaves existing entries in their original
      order, is byte-identical on a second run, never edits any repository's own
      `.gitignore`, and exits 0 when the config or the path is unwritable.
- [ ] `jev-record` records a call that answered 7 of 125 questions with
      `questionCount: 125`, `answerCount: 7` and 118 `unansweredIds`, and both maps whole —
      the case an empty answer map from `ask()` cannot be told from a full one.
- [ ] A 401 and a 422 the Jev client turned into an empty answer map are each readable from
      the record, with the endpoint's own error body attached: `body` when it was JSON,
      `bodyText` when it was prose.
- [ ] An endpoint that never answered records `status: null` with an `error`, and the proxy
      relays 502 rather than synthesising a response.
- [ ] `TYPESAFE_API_KEY` reaches the upstream as an `Authorization` header and appears in no
      file the session wrote — including when the endpoint echoes it back inside a 401 body,
      and when the key carries regex metacharacters.
- [ ] A caller that sent its own `Authorization` keeps it; the proxy supplies one only when
      the caller sent none.
- [ ] `jev-record start` prints a URL that already answers, `stop` lets the proxy write its
      closing session file, and `read` reports the exchange without opening the record.
- [ ] `pnpm run check:toolkit` and `pnpm test` pass in CI.
- [ ] A fresh `npx` install lands a runnable shim on the device root **and** leaves a
      bare `my-command-tools` call working in a new shell.

## Related

- Spec: [Install wizard](install-wizard.md) — the wizard that installs it
- Spec: [Adding a command](adding-a-command.md)
