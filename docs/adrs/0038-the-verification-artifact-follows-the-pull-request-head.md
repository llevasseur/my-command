---
type: adr
title: The verification artifact follows the pull request head, and its text names the verified commit
description: The verification artifact is attached to the PR's current head so GitHub and T3 Code list it, and the document and the PR body say in words which commit was verified and how far before the head it is.
tags: [process, github, verification, screenshots, decisions]
timestamp: 2026-12-31
decided-by: /task
ratified: false
---

# The verification artifact follows the pull request head, and its text names the verified commit

## Status

Accepted. It supersedes decision 2 of
[ADR 0037](0037-verification-evidence-is-a-pull-request-artifact.md), "Tied to the verified
commit". The request set the direction: attach to the head, keep naming the verified commit, never
upload again to move, and treat a failed move as a warning. **The choices under "Decided here" were
made by `/task`, not ratified by a human**, under
[ADR 0005](0005-agent-authored-decisions-are-marked-in-frontmatter.md).

## Context

ADR 0037 rejected attaching the artifact to the PR head because that "would also claim that
commits made after verification were verified". It accepted that GitHub's list would then leave the
evidence out, and counted on the link in the PR body.

That cost more than expected. `gh pr-artifact list` and T3 Code's Artifacts tab show only the
head's artifacts, and a run often pushes after `/verify`: a `/clean` commit, a review fix, a `/mc`
merge. In llevasseur/colour-and-beauty, PR 238 has its artifact on `a3c3b1af` and its head at
`cb233eb9`, so both lists are empty. PRs 234 and 237 are the same. A reader sees "No artifacts for
this revision" and can take it to mean that nothing was verified.

## Decision

1. **The association says where the evidence shows. The text says what was verified.** The artifact
   is attached to the head that GitHub reports. The document's table and the PR body line name the
   verified commit.
2. **A later head is stated in both places**, as "verified at a3c3b1a, 2 commits before the head
   (cb233eb)". The document adds that nothing committed after a3c3b1a was verified.
3. **A push moves the artifact and uploads nothing.** `pr` does it for its own pushes. The
   `evidence` verb does it after any other push and once before each merge.
4. **A failed move is a warning.** It blocks nothing, and it never posts the comment, because the
   artifact is still up.

### Decided here

- **The sentence names the head it counted to.** A count alone is wrong after the next push. With
  the id it stays a true statement about that head, even when no command runs afterwards.
- **A move edits the document as well as the association**, in one `gh pr-artifact edit` with
  `--commit` and `--body-file`. The body is the one GitHub holds, with one sentence replaced, so the
  image URLs do not change. An edit of the association alone would leave the document silent about
  the later head.
- **The digest leaves the sentence out**, so a move never makes the evidence look new.
- **The count comes from GitHub's compare endpoint.** It includes the commits a merge from the base
  brought in. When a rebase took the verified commit out of the branch, the text says that instead
  of counting.
- **The head is the branch's ref on GitHub**, with the PR's own `head.sha` as the fallback. The PR's
  copy can lag the ref just after a push.
- **`evidence` reads only GitHub.** The verified commit comes from the document, so it works from any
  checkout and after the screenshots have aged out.
- **Only the artifact the PR body links is moved.** `pr` takes the line out when a fallback comment
  replaces the evidence. The artifact left behind holds an older verdict, so it stays off the head.
- **When the head cannot be read, a new artifact goes on the verified commit** with a warning, and
  the next `pr` or `evidence` moves it.

## Alternatives considered

- **Leave it on the verified commit and rely on the link.** That is ADR 0037, and it left
  the lists empty.
- **Publish with no commit.** GitHub lists an artifact with no commit whatever the head is. It would
  need no moves, but an association cannot be removed, so it could not fix a PR that has one.
- **Move the association and leave the document alone.** Fewer bytes, but the document would sit on
  a commit nobody verified without saying so.
- **Repeat the move in each command that pushes.** One verb keeps the rule in one place.

## Consequences

- Each move adds a version to the artifact's history.
- A push made by hand, or by a tool outside MyCommand, hides the evidence until the next `pr` or
  `evidence`. The text is still true meanwhile.
- A move also edits the PR body, so a workflow triggered by `pull_request: edited` runs again.
