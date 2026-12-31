---
type: feature
title: pr
description: Create or update the PR for the current branch with a concise bulleted description, written straight to GitHub.
tags: [command, git, github]
timestamp: 2026-07-15
updated: 2026-12-30
dirty: true
---

# pr

## Summary

Pushes the current branch and creates or updates its pull request with a concise,
bulleted description derived from the branch's commits and diff. Removes the local
worktree at the end only when this session created it **and** no command that invoked
`/pr` owns its teardown.

In T3, Codex links an opened or updated PR immediately, even from the finisher. It leaves the thread checkout and any borrowed worktree in place.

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

### The description's shape is stated, checked, and measured

"Concise bullet-point form" was one sentence at the head of a step that then spent about
350 words on transport mechanics, plus one Notes bullet at the foot of the file that a run
only reached after the body was already written. It lost: a recorded run produced a
1244-word body with 9 headers and 10 standalone prose paragraphs with that rule in place.

The rule now owns its own step and states numbers instead of adjectives, in
`src/shared/pr-body-shape.md` so it travels with any command that reaches `/pr`. Bullets
only — a line that is neither a `-` bullet nor a `##` header does not belong; the first
line is a header, never prose; one idea per bullet at one to two sentences, and a bullet
past about 40 words is split or cut; headers only past about 6 bullets and 4 at most,
sentence case, 2 to 4 words; under 400 words, hard stop at 600. The named failure mode is
writing the body as a record of the author's work — compliance notes, gate output, docs
inventories, "what I checked" — each of which earns one terse bullet or none, and belongs
in the run's closing turn instead. The test for any line is whether a reviewer who never
saw the request would act differently for having read it.

Two things hold the rule up. A numeric self-check runs immediately before the
`my-command-tools pr` call — word count, em dashes, bold runs, non-bullet lines — with the
four numbers stated in the report, mirroring `/task` Step 2.5's anti-slop lint. And the verb
itself measures what it is handed: `my-command-tools pr` computes the word count and bullet
count from the `--body-file` and returns `bodyWarnings` when the body is over budget or
carries no bullets. That one warns and never blocks, and it is the only one a model
cannot skim past.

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

### The evidence is a pull request artifact

`pr` publishes the newest run as one Markdown artifact named `verification`, on the PR's
Artifacts tab, through GitHub's `gh pr-artifact` extension
([ADR 0037](../adrs/0037-verification-evidence-is-a-pull-request-artifact.md)). It holds:

- the verdict, tier, round count and commit;
- the recorded failures, each with its provenance or "cause not established";
- the screenshots, each with its label and sentence;
- "What these shots do not prove";
- the verifier's [clean pass video](verify.md#the-clean-pass-video), when a green run saved one.
  Only a file named `clean-pass` is published, so a recording of anything else stays on the
  machine. GitHub plays both formats as they are, the WebM from `playwright-cli` and the MP4 from
  T3 Code. It may refuse a video that is too large for the plan. The document then says so,
  and `recording` reads `failed`.

**It is attached to the PR's head, and it names the commit that was verified**
([ADR 0038](../adrs/0038-the-verification-artifact-follows-the-pull-request-head.md)). GitHub and
T3 Code list only the head's artifacts, so evidence left on an older commit looks missing. `pr`
reads the head from GitHub, not from the checkout. The verified commit is the one `shots record`
wrote into `verdict.json`. When the head is later, the document and the PR body line both say so,
for example "verified at commit a3c3b1a, 2 commits before the head (cb233eb)". The sentence names
the head it counted to, so it is still true after another push. When the checkout had uncommitted
or untracked files, the document, the body line and `dirty` all say so.

**A later push moves it.** `pr` moves the artifact for its own pushes. After any other push, and
before each merge, the commands run `my-command-tools evidence <pr>`. It changes the commit and
that one sentence in a single edit, keeps the uploaded images, and writes nothing when the
artifact is on the head already. It moves only the artifact the body line links, so evidence that a
fallback comment has replaced stays where it was. A failed move is a warning. It never blocks a push, a PR or a
merge, and it never posts the evidence again as a comment.

**A re-run adds a version under the same name.** GitHub's version history keeps the earlier
runs, so this path has no "Earlier captures" link and deletes nothing. A digest hidden in the
document covers its words and its files. A re-run with the same digest uploads nothing.
`status` reads `moved` when the artifact went to a new head, and `unchanged` when it was there. Each publish carries only the newest run. `leftOut` names every
recorded run whose images are in no version and in no comment still on the PR.

**The PR body ends with one `**Verification:**` line**: the verdict, tier, rounds and commit,
then the link. The Artifacts tab is a preview each user turns on, and for anyone who has not,
the link opens the plain PR page. So the line states the outcome itself, and ends with what to do
if that happens. That hint is on every PR and is not the result of a check. A re-run replaces it,
and an update with nothing to publish carries it over.

**The screenshot comment is the fallback.** `pr` posts it when the extension is missing, the
record names no commit, or publishing failed. `via` says which route was used and `fallback`
says why. One run never reaches both. `pr` looks for an artifact holding this evidence before it
posts a comment. When that lookup fails and an artifact may be up, it posts nothing and
`shotsWarning` says to run `pr` again. Once the artifact is up, `pr` removes any fallback comment
that shows the same run, and `leftOut` names an older run that went with it.
`my-command-tools doctor` reports the extension under `prArtifact`, with the install command.
Nothing installs it for you.

The sections below on the comment describe that fallback. The gate, the labels, the table
layout and the read-back check are the same on both routes.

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
described is held back with the rest of the comment, as the next section says.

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

**In the comment, each run publishes its own shots once.** A branch verified more than once has a verdict file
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
thing the round could not prove. The caller saves the verifier's replies to a file and passes it
to `shots record` as `--saw-file`, so the record beside the images holds the read-back as
written and `pr` only renders it. Retyping each line as a `--shot` is what lost them: one run's
verifier read back 27 screenshots, its caller passed 12, and 15 went up with no caption. Generating a description at publish time would mean describing an image nobody
in that process had looked at, which is the failure the read-back rule exists to prevent.
The same rule covers a shot with nothing to say: an empty landing page or a framing crop is
described as exactly that, in its own sentence, rather than padded with a significance it
does not have.

**No screenshot goes up without a label and a sentence.** `shots record` refuses, writing
nothing, while any image in its run has no line, and lists each by absolute path so the caller
can open it in the shots folder, look at it, and write one. A record that still reaches `pr`
with a gap, from an older toolkit or a hand-written file, gets the same treatment at publish
time: `pr` creates or updates the PR, publishes no screenshots, and lists each unlabelled
image under `shotsUnlabelled`. `/pr` then carries over the verifier's line for each one, or
opens the image and writes one, records it with `shots describe`, and runs `pr` again. That
second call reuses the PR and publishes them. A round that named no gaps gets a bullet
saying none were written down, not that none exist. Pipes in the verifier's prose are
escaped so they cannot split a cell, and em dashes are replaced with commas to keep the
generated markdown in house style whatever the agent typed. The comment's digest covers
the labels, sentences, and gaps as well as the image bytes, so re-recording the read-back
over the same shots replaces the comment rather than reusing the stale one.

### How the fallback comment is built

`gh pr comment <number> --body-file <path> --attach <file>` uploads each attached file to
GitHub's own `user-attachments` CDN, the one an artifact's files go to as well, and prints the
comment's URL. That CDN serves under the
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

The result is reported as `screenshots`, with `via: comment`, the comment's URL and `fallback`, so
`shotsWarning` is left for what genuinely could not be published: images beside no recorded
verdict, unlabelled images held back, a comment `gh` refused, the overflow past 50 files, or a
comment whose images do not render. On a freshly created PR the number comes from the `gh pr view` lookup, or from the
`/pull/<n>` URL `gh pr create` printed when that lookup misses, so the comment is posted
either way.

### What is published is proven to render, not assumed to

The artifact is read back and checked the same way, from its own endpoint.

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

Teardown happens only when **this session created the worktree and no command that
invoked `/pr` owns its teardown**. Then it force-removes
at the end (`ExitWorktree` with `discard_changes: true`), expecting the task's commits to
live on the worktree — they were pushed to origin, so only the redundant local copy is
discarded.

When `/pr` runs as someone else's subagent — `/task --sub` Step 3 dispatches `/clean` +
`/pr` into a fresh one — it does not own the worktree, so it skips teardown entirely and
the dispatching command removes the workspace after it returns. It skips teardown in the
inline case too (`/task` without `--sub`, where `/pr` runs in the very session that created
the worktree): that command's own Step 3 removes it immediately afterwards, and has a push
check to run first. Attempting removal there is
what produced the recurring `not the owner of the worktree` refusal: `ExitWorktree`
refuses, and `git worktree remove` refuses too while the owning session's liveness lock is
held. If `ExitWorktree` refuses anyway, `/pr` steps out with `action: "keep"` and tries
`my-command-tools worktree end`, which re-checks the work is on origin; if git still
refuses because a live session holds the worktree, it leaves the path in place and says so
rather than forcing past the lock.

Commands that set a worktree up and then delegate — [fb](fb.md) `--target`,
[review](review.md), [task-bootstrap](task-bootstrap.md), [revive](revive.md) — tear their
own down with `ExitWorktree` (`action: "keep"`) followed by `worktree end`, since a
worktree entered via `EnterWorktree({path})` is one `ExitWorktree` will not remove.

## Related

- Command source: `src/commands/pr.md`
- Invoked by: [task](task.md) as the final step
- Spec: [Adding a command](../specs/adding-a-command.md)
