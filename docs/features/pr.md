---
type: feature
title: pr
description: Create or update the PR for the current branch with a concise bulleted description, written straight to GitHub.
tags: [command, git, github]
timestamp: 2026-07-15
updated: 2026-10-27
dirty: true
---

# pr

## Summary

Pushes the current branch and creates or updates its pull request with a concise,
bulleted description derived from the branch's commits and diff. Removes the local
worktree at the end only when this session created it **and** no command that invoked
`/pr` owns its teardown.

## Flags / Parameters

- `--draft` / `-d` — mark the PR as a draft (converts an existing non-draft PR to
  draft too). Default is **not** draft.
- `--base <branch>` — the branch a new PR targets. Without it, `/pr` keeps an existing
  PR's base, targets the open PR a stacked branch was cut from (its head is an ancestor
  of `HEAD`), and otherwise targets the repo's default branch. `/task` passes its own
  `--base`, or the spec branch under a `stacked` workflow contract.
- `--spec <dir>` — the spec folder this branch implements. Adds a `## Spec` section
  linking `spec.md` and the `tasks.md` progress.
- Everything after the flags is an optional **title / extra context** for the
  description.

## Behavior

Refuses to run on the repo's default branch. The push and the create-vs-update decision are one
`my-command-tools pr` call: it pushes, finds the branch's open PR if there is one, and
either edits it or opens a new one against the default branch. Only pushes existing
commits and writes PR metadata — never creates commits. An existing PR keeps its title
unless `--retitle` is passed, and `--draft` only ever moves a PR *toward* draft: an
existing draft stays a draft, flag or not, and `/pr` never promotes one — the verb runs
`gh pr ready --undo` only to move a non-draft PR *into* draft. Only
`/god` promotes a draft, deliberately, right before merging.

### The prompt states intent only

`src/commands/pr.md` is a minimal command: a few lines of intent and none of the shared
includes. It carries the goal and the few rules a model would otherwise get wrong, not
step-by-step mechanics or incident history.

What those lines keep:

- **Push and write metadata only.** Ship what's committed, and stop on the default branch.
  A direct run that finds uncommitted changes asks whether they belong in this PR before
  publishing; a run nested under `/task` or `/fb` never commits.
- **Title from the net change.** The title and opening bullets come from
  `git diff origin/<base> HEAD`, not from commit subjects, and the body says when GitHub's
  diff will show more than that, as on a branch with no merge base.
- **A plain Title Case title.** No conventional-commit `<type>:` prefix: "Turn Setup-Node's
  pnpm Cache Back On in the Scripts Job", not "ci: turn setup-node's pnpm cache back on in the
  scripts job".
- **Write the body without tripping a gate.** The `Write` tool under `$CLAUDE_JOB_DIR/tmp/`,
  never a heredoc or bare `/tmp`, and a quoted glob when probing for a PR template.
- **The body is for a reviewer who never saw the request.** Bullets only, under 400 words,
  each one line of about 15 words that reads at a glance, and no log of what the author
  checked. Tone is left to the user's own `CLAUDE.md` or
  `AGENTS.md`, not named in the prompt.
- **One publish call.** `my-command-tools pr --body-file` pushes, creates or updates, and
  carries assets and screenshots, so none of that needs explaining in the prompt. `--retitle`
  goes on when the user gave a title or the existing one is stale.
- **Read the verb's warnings.** A `bodyWarnings` means cut and republish; a `shotsWarning` or
  failed screenshot goes in the report.
- **Never take a PR out of draft.** Only `/god` promotes one.
- **Teardown and handback.** Remove a worktree only this session created and nothing invoked
  `/pr` into, falling back to `worktree end` when `ExitWorktree` refuses. A nested run reports
  beside the invoking command's next tool call, a direct run closes in a message with no tool
  call, and every run ends with `RETURN /pr`.

It has no numeric self-check before publishing, no `STEP <n>/<N>` markers, and no
closing-turn or anchor includes. The `pr` verb measures the body and returns `bodyWarnings`
when it is over budget or has no bullets, and the prompt tells the run to act on it.

`scripts/check-commands.sh` lists `/pr` in `MINIMAL`, which exempts it from invariants 6, 15
and 19. Instead the gate requires the close, the nested handback, the exact `RETURN /pr`
marker, and the kept rules: default-branch stop, ship what's committed, ask about uncommitted
changes, never out of draft, `--body-file`, and `bodyWarnings`.

### Assets in the description are never dropped

Updating a PR rewrites its body wholesale, and the replacement is authored from the
branch's commits and diff — which know nothing about a screenshot or screen recording
someone pasted into the PR by hand. Before editing, `my-command-tools pr` reads the
current body and carries its assets forward: markdown images, `<img>`/`<video>`/`<audio>`
/`<picture>` elements, and links to GitHub-hosted attachments (`user-attachments/assets/`,
a repo's own `/assets/` path, `(private-)user-images.githubusercontent.com`), including a
bare attachment URL, which GitHub embeds on its own.

A media element carrying no source is **not** an asset. `<img>` written inside a sentence
about `<img>` tags is prose, and the first version preserved it: this repo's own PR
description grew an `## Assets` heading with a bare `<img>` under it, taken from a bullet
that explained how the screenshot section is built. The URL is now read from `src`,
`srcset`, or `poster`, and a match with none of them is skipped rather than carried over as
its own matched text.

Each is reinserted verbatim, so alt text and sizing attributes survive the round trip.
Assets are de-duplicated by URL, so the same image appearing twice is carried once.
Anything the rewritten body already references — matched by URL — is left where the new
body put it; the rest is appended under an `## Assets` heading, reusing that heading when
the body already has one so repeated updates collect into one section instead of stacking.
Where markup nests, the outermost match wins, so a `<picture>` is kept whole rather than
shredded into its `<img>`. Updates report the carry-over count as `assetsPreserved`.

### A browser-verified branch carries its screenshots

`/verify` and `/task` Step 2.6 capture screenshots of the running app straight into
`~/.my-command/shots/<repo>/<branch>/run-N/`, one directory per verification run. Until now
nothing put them in front of a reviewer:
the person who most needed to see what the change looked like had to be told a path on the
author's machine.

`my-command-tools pr` embeds them, gated on the **verdict `/verify` Step 6 records beside
them**. That record — `verdict.json`, written by `my-command-tools shots record` — names
the driver tier the loop ran and the verdict it reached, and `pr` publishes the
screenshots when the tier is a browser (`playwright`), or when it is `http` and the record
carries at least one `saw:` read-back of the evidence pages that tier renders from its
recorded exchanges ([ADR 0035](../adrs/0035-the-http-tier-publishes-rendered-exchange-evidence.md)).
A branch with no screenshots attaches nothing and says nothing. A branch verified at
`static`, or at `http` with no read-back, has nothing inspected to show, so it attaches
nothing and says nothing too. Screenshots sitting beside no record at all produce a `shotsWarning`, since
something is there to attach and nothing says whether it may be — in practice that means
Step 6 was skipped.

**The verdict itself never gates it.** A `red` loop's screenshots are the ones a reviewer
most needs, and withholding them would hide the failure the loop found, so the verdict is
reported alongside the count and tier and does nothing else.

**The caption says captured *and inspected*, and means it.** Every run that publishes is
one whose agent must read each screenshot back and state what the image showed before it
may reach `green`. An `http` caption opens by saying the images were rendered from recorded
HTTP exchanges and were not loaded in a browser, so the tier label stays honest about what
the image proves — see [Looking at the
screenshots](verify.md#looking-at-the-screenshots). So an image in this comment is one that
was looked at, not one that was merely taken, and the caption is the reviewer's only signal
of that. The exception is a keep recorded before that rule existed: its `verdict.json` says
`playwright` and nothing in it distinguishes an inspected round from an unexamined one, so
those images carry the newer caption on the older promise. Re-verifying the branch replaces
them.

### Why the tier, and not the diff

The first version of this gated on the diff: markup and stylesheet extensions counted
anywhere, script files counted under a directory that serves a UI. It was wrong in both
directions, and the interesting direction is the first one.

A backend change verified **through** the frontend attached nothing. Widen a datastructure,
prove in a browser that a dynamic frontend picked it up without needing an edit, and the
screenshots proving exactly that were withheld, because no frontend file appeared in the
diff. That is the case where the evidence is least reproducible from the diff alone and so
most worth attaching. The other direction was quieter but real: a frontend diff nobody ever
exercised would attach whatever stale images were lying around in the keep.

The tier answers the question the glob was guessing at. `/verify` only reaches the browser
tier when it actually drove one, and it is the one component that knows which tier it ran.
So the loop records that fact and `pr` reads it, instead of inferring visual relevance from
file extensions. The cost is a dependency between two commands that were independent: a
branch verified before this record existed, or by hand, attaches nothing until
`shots record` runs.

Screenshots are read from the keep, which is where they were written, so it makes no
difference whether `/pr` runs before a teardown, after one, or after a teardown that preserved
nothing. A branch's images are named for the run directory they sit in — `run-1/home.png` — so
two runs that photographed one view are two images rather than one overwriting the other. A
workspace's `.my-command/shots/` is still read as a fallback, for a run that began before the
keep held run directories, and it wins a bare name collision as the newer of the two.

**Every verdict file is read, not only the newest.** A branch verified more than once has one
`verdict.json` per run directory, each describing only the shots its own round took. Reading one
and stopping published every earlier round's screenshots as unlabelled with their read-back
sitting in the file next to them. So the records merge: the newest decides the tier and verdict,
because the tier gates publishing and must not regress to an older run's, and the per-shot notes
and gaps are unions. **A note is keyed by its run directory as well as its filename**, which is
what stops two rounds' `home.png` folding into one entry — where they did, the later round's
sentence silently replaced the earlier one and then captioned both images. A shot no record ever
described is still unlabelled — that case is a verifier that skipped its read-back, and the fix
is still to record its `saw:` line.

The keep is not permanent. `worktree end` ages it out after each teardown, dropping any **run**
whose newest file is older than seven days, images and verdict together. The run is the unit, not
the branch, so a fortnight-old round goes without taking last night's round on the same branch
with it. A verdict describing
images that are gone publishes nothing and images with no verdict cannot be published at all, so
the two only ever go as a pair. GitHub serves an attachment comment from its own CDN copy, so a
comment already posted keeps rendering once the local originals expire; what expires is the
ability to publish them *again*.

Filenames decide the layout. A stem carrying a `before` or `after` marker at either end —
`home-before.png`, `after_home.png`, `settings.after.png` — pairs into a **before/after
table**, one row per view, before column then after; a view with only one side still gets
its row, with the missing cell saying so, because that is more use to a reviewer than
losing the pairing. Everything with no marker renders as a **grid**, two columns wide, or
one column when there is one shot: a lone image still sits in a table, never loose in the
body. Images are markdown rather than `<img>` elements, because `![alt](<path>)` is the
only shape `gh` rewrites into an uploaded URL. `--no-shots` switches the whole thing off.

**A pair is always two files in one run directory**, never one file matched against another
run's, and both are captures that run took itself, the before on the base branch. A verifier
handed the branch's baseline compares against it in its `saw:` sentences and never copies an
earlier image into its own run, since that image was already published with its own run. The
View column names the run only when the body carries more than one, so the ordinary
single-run table reads as it always did.

**Each run publishes its own shots once.** A branch verified more than once has a verdict file
per run, and publishing all of them re-posted every earlier run's images in each new comment.
The verb now publishes the latest run's shots only, and when a screenshot comment from an
earlier run is already on the PR, the new comment opens with "Earlier captures: <url>" and keeps
that comment rather than replacing it. The marker names the runs a comment covers
(`<!-- my-command-shots <digest> runs=run-2 -->`), which is how the verb tells an earlier run's
comment from one to replace. Every run is merged into one comment only when the PR has no
earlier comment to link, and a comment posted before the marker named runs is treated as an
earlier one.

### Every cell says what its shot is and what it proves

The first table put raw filenames next to images: a reviewer saw a grid of screenshots and
one caption for all of them, with nothing saying which claim each image supported.
`settings-round-3.png` names a route and a round, not a claim.

Every screenshot cell now has one fixed shape, in one fixed order: a **bold label** naming
what the shot is, the **image**, and **one sentence** on what the shot proves. `<br>` breaks
the three apart, since it is the only line break a markdown table cell renders. The comment
then closes with a `### What these shots do not prove` section listing the gaps the
verification round could not close, so a reader learns the boundary of the evidence in the
same place they read it.

**The words come from the verifier, not from `pr`.** `mycommand-verifier` already reads
every screenshot back on the `playwright` tier and writes one `saw:` line per shot. That
line now carries three parts, `<file> | <label> | <sentence>`, plus one `gap:` line per
thing the round could not prove, and the caller passes each of them to `shots record` as
`--shot` and `--gap`, so the record beside the images holds the read-back and `pr` only
renders it. Generating a description at publish time would mean describing an image nobody
in that process had looked at, which is the failure the read-back rule exists to prevent.
The same rule covers a shot with nothing to say: an empty landing page or a framing crop is
described as exactly that, in its own sentence, rather than padded with a significance it
does not have.

A shot the record never described is not dropped and not invented for. It is published
under the label `Unlabelled screenshot` with a sentence saying the verifier left no read-back
for it, and `pr` names the count in `shotsWarning`, because the fix is to go back for the
verifier's line rather than to write one here. A round that named no gaps gets a bullet
saying none were written down, not that none exist. Pipes in the verifier's prose are
escaped so they cannot split a cell, and em dashes are replaced with commas to keep the
generated markdown in house style whatever the agent typed. The comment's digest covers
the labels, sentences, and gaps as well as the image bytes, so re-recording the read-back
over the same shots replaces the comment rather than reusing the stale one.

### Why every repository gets an attachment comment

`gh pr comment <number> --body-file <path> --attach <file>` uploads each attached file to
GitHub's own `user-attachments` CDN and prints the comment's URL. That CDN serves under the
**reader's** own credential, which is what makes one route work for every repository: a
private repo renders it as readily as a public one, where a `raw.githubusercontent.com` link
would need a credential neither the reviewer's browser nor GitHub's image proxy has. One
comment per `pr` run carries every image, up to `gh`'s limit of 50 files per command; past
that the overflow is reported as a warning rather than silently dropped.

**This used to be two routes, and the second one rested on a claim that is no longer true.**
A public repository's bytes were committed to a `my-command-shots` side branch of the
repository under review and linked from `raw.githubusercontent.com`, because a PR body
written by a tool was held to be unable to carry a `user-attachments` URL at all. Measured
against `gh` 2.100.0, that is false: `--attach` is on `gh pr create`, `gh pr edit`,
`gh pr comment` and `gh issue comment`, and `gh pr create --help` states outright that the
attachment is appended to the body and that a matching body reference "is rewritten to point
at the uploaded asset". So the capability gap the side branch was the price of does not
exist, and the branch — orphan, append-only, growing forever, on the repository being
reviewed — bought nothing. It is gone, along with the `gh repo view` privacy probe that
chose between the two.

**The body is still not where the screenshots go, for a different reason.** Each `--attach`
uploads afresh and mints a new URL, so a re-run would append the same image again under a
new link, and `pr`'s own preserve-assets-by-`src` rule would faithfully keep every stale
copy. The comment route has an idempotency mechanism already, described below, and one
route with that property beats two without it.

**The body-to-attachment rewrite matches on the reference string, and that is the whole
mechanic.** `gh` rewrites an `![alt](<path>)` in the body to its uploaded URL only where that
path string is byte-for-byte identical to the string passed to `--attach`. An absolute path
in both places works and keeps the markdown table intact. When the two differ, `gh` does not
fail: it appends every attached image to the end of the comment and leaves the body's
reference as a broken link — which is what a hand test produced when the body said
`./dashboard-after.png` and `--attach` was given an absolute path. So the verb copies each
screenshot into a temp directory under a markdown-safe name, renders the section against
those copies, and hands `--attach` the same strings. Staging rather than attaching in place
keeps a space or `)` in the repository's own path out of the reference, and keeps the
user's home path out of the comment. The paths are passed **bare**: `--attach 'file#alt
text'` does set alt text from the suffix, but its interaction with reference matching is
unverified, so the alt text is written body-side in the markdown instead. Mechanics
confirmed by hand against `gh` 2.100.0.

**One comment per PR, not per run.** A hidden marker carries it — `<!-- my-command-shots
<digest> -->`, hashing the attached names and bytes. Before posting, the verb lists the PR's
comments for that marker: a match with the same digest is reused as it stands and its URL
reported, and one with a different digest is deleted once the replacement is up. A PR that
`/fb` or `/review` updates three times carries one screenshot comment, not three.

The result is reported as `screenshots`, with `via: comment` and the comment's URL, so
`shotsWarning` is left for what genuinely could not be published: images beside no recorded
verdict, a comment `gh` refused, the overflow past 50 files, or a comment whose images do not
render. On a freshly created PR the number comes from the `gh pr view` lookup, or from the
`/pull/<n>` URL `gh pr create` printed when that lookup misses, so the comment is posted
either way.

### The comment is proven to render, not assumed to

`gh` exiting zero proves a comment was created. It does not prove a reviewer can see
anything in it, and the reference-matching mechanic above is exactly why: where the body's
`![alt](<path>)` is not byte-for-byte the `--attach` string, `gh` appends the images, leaves
the reference pointing at a temp path on the author's machine, and still exits zero. The
failure is silent on the author's side and total on the reviewer's — a `## Screenshots`
table of broken image icons. Staging the files under matching names is what avoids it; it is
not what proves it was avoided.

So the comment is read back and checked, in two stages, because they fail for different
reasons and only one of them is about the network.

- **The references.** `gh api repos/<owner>/<repo>/issues/comments/<id>` returns the body as
  GitHub holds it. Every attached file must appear as a markdown image whose alt text is the
  screenshot's name and whose href is on the attachment host, and no image reference may
  point anywhere on a filesystem. A local path under a name nobody attached is the same
  broken link seen from the other end, so it is counted too, once.
- **The bytes.** Each attachment URL is requested — HEAD first, since it needs no body,
  falling back to GET where the response carries no length — and must answer 2xx with a
  non-zero length. A rewritten reference to an asset the CDN will not serve renders no
  better than a path. The credential goes over `curl`'s stdin config rather than argv, where
  a token is readable by every process on the machine. `MY_COMMAND_SHOTS_PROBE=0` drops this
  half and keeps the first, for a machine that cannot reach the CDN at all — where every URL
  would read as dead and the warning would be about the network rather than the comment. It
  is also what keeps the unit suite offline.

The outcome lands on the result as `rendered` and `failed` counts beside the image count, and
anything that did not render goes into `shotsWarning` with the reason per file. **It never
fails the run.** The PR is open and pushed by the time this check runs, and a comment with a
dead image link is a defect in the comment, not a reason to withhold the pull request — so
the verb reports it and returns. Nothing about the existing gates moves: the browser tier
still decides whether images are published at all, the verdict still never withholds them,
and `--no-shots` still switches the whole thing off.

**The digest-reuse path is checked identically.** A comment carried over from a previous run
was verified when it was posted, but an asset can stop resolving afterwards, and reuse is the
path where nothing would otherwise look at it again. So the check runs on the reused comment's
own URL rather than being skipped as already-proven work.

### Worktree teardown is ownership-scoped

Teardown happens only when **this session created the worktree and no command invoked
`/pr`**. The branch is pushed by then, so removing the worktree discards only the local copy.

When `/pr` runs as someone else's subagent (`/task --sub`) or inline inside `/task`, the
invoking command owns the worktree and removes it after `/pr` returns. Removing it from
inside `/pr` is what produced the recurring `not the owner of the worktree` refusal.

Commands that set a worktree up and then delegate — [fb](fb.md) `--target`,
[review](review.md), [task-bootstrap](task-bootstrap.md), [revive](revive.md) — tear their
own down with `ExitWorktree` (`action: "keep"`) followed by `worktree end`, since a
worktree entered via `EnterWorktree({path})` is one `ExitWorktree` will not remove.

## Related

- Command source: `src/commands/pr.md`
- Invoked by: [task](task.md) as the final step
- Spec: [Adding a command](../specs/adding-a-command.md)
