---
type: adr
title: Verification evidence is a pull request artifact, with the screenshot comment as the fallback
description: my-command-tools pr publishes a branch's verification evidence as one Markdown pull request artifact tied to the verified commit, links it from the PR body, and posts the screenshot comment only when the artifact cannot be published.
tags: [process, github, verification, screenshots, decisions]
timestamp: 2026-12-30
decided-by: /task
ratified: false
---

# Verification evidence is a pull request artifact, with the screenshot comment as the fallback

## Status

Accepted, with decision 2 superseded by
[ADR 0038](0038-the-verification-artifact-follows-the-pull-request-head.md): the artifact is now
attached to the PR's head, and its text names the verified commit. The rest stands.

The request set the direction: an artifact named `verification`, tied to the verified
commit, with the comment as the fallback. **The choices under "Decided here" were made by
`/task`, not ratified by a human**, under
[ADR 0005](0005-agent-authored-decisions-are-marked-in-frontmatter.md).

## Context

`my-command-tools pr` posted a branch's screenshots in a `## Screenshots` comment. A comment has
no versions and no commit, so the verb found its own comments by a hidden marker, deleted the one
it replaced, and linked the ones it kept as "Earlier captures".

GitHub pull request artifacts, in public preview since 2026-12-15, are documents on a pull
request's Artifacts tab. Each has a name, a version history, and a commit per version. The
`gh pr-artifact` extension publishes them and uploads their images.

## What the trial showed

A trial on PR #248, with extension v0.5.1, published two screenshots in a table and one MP4:

| Question | Result |
| --- | --- |
| Do the images load? | Yes. Both `user-attachments` URLs answered 200 with image bytes, and GitHub's Markdown renderer kept them in their table cells. |
| Does a recording work? | Yes. The reference became a bare video URL, which answered 200 as `video/mp4`. |
| Does a hidden marker survive? | Yes. |
| What does the link show without the preview? | The plain PR page. |
| Is the commit checked? | No. An id that does not exist was accepted. |
| Can a commit be cleared? | No. Publishing with none kept the earlier one. |
| Does the default list show a version for an older commit? | No. `commit_oid=all` does. |
| Does the same content twice add a version? | No, but each upload gets a new URL, so a document with images always differs. |

The rendered Artifacts tab itself was not seen: the browser available to the run was not signed
in to GitHub. T3 Code's pull request tool returned the artifact with its rewritten image URLs. Its
Artifacts tab was not checked by eye.

## Decision

1. **One generic Markdown artifact named `verification`.** Attachments work only on Markdown
   artifacts, so it is not HTML.
2. **Tied to the verified commit.** Superseded by ADR 0038. `shots record` writes `HEAD` into `verdict.json`, and `pr`
   passes it as `--commit`.
3. **The comment stays as the fallback**, and one run never reaches both. `doctor` reports the
   extension. Nothing installs it.
4. **One line in the PR body** gives the verdict, tier, rounds, commit and link.

### Decided here

- **A digest in the document decides "unchanged".** It covers the words and the files' bytes.
- **Only the newest run is published.** Version history holds the earlier ones. Runs that were
  never published are named in `leftOut` rather than merged in, because one version can name only
  one commit.
- **A failed lookup posts nothing when an artifact may be up.** The run warns and asks for another
  `pr`. Showing the evidence twice was ruled out by the request, and a late artifact is not lost.
- **A fallback comment goes once the artifact shows its newest run**, even when it also showed older
  ones. `leftOut` names those, and their files stay in the shots folder until they age out.
- **An artifact whose image uploads all failed still counts as published.** Its text is on the PR, so
  a comment would repeat it. `failed` and a warning report it, and the next `pr` uploads again.
- **A record with no commit uses the comment.** Publishing it could leave the evidence tied to an
  earlier run's commit.
- **The body line states the outcome, not only a link**, since the link shows a reader without the
  preview nothing new.

## Alternatives considered

- **Tie it to the PR head.** The default list would always show it. It would also claim that
  commits made after verification were verified.
- **Drop the comment.** Every device without the extension, and every account without the preview,
  would lose its screenshots.
- **Call the REST API directly, without the extension.** The document can be saved that way. The
  image upload has no documented endpoint.

## Consequences

- When `/clean` commits after `/verify`, GitHub's default artifact list leaves the evidence out.
  The body link still opens it for anyone with the preview. ADR 0038 removes this one.
- The preview can change. A break shows up as `via: comment` with the reason, not as lost
  evidence.
- The comment code, its marker and its "Earlier captures" links stay for the fallback.
