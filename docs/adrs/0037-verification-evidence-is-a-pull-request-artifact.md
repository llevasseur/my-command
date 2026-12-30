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

Proposed. A trial publish on the pull request that adds this record settles the design.

## Context

`my-command-tools pr` posts a branch's screenshots in a `## Screenshots` comment. A comment has no
versions and no commit, so the verb finds its own comments by a hidden marker, deletes the one it
replaces, and links the ones it keeps as "Earlier captures".

GitHub pull request artifacts, in public preview since 2026-12-15, are documents on a pull
request's Artifacts tab. Each has a name, a version history, and a commit per version.
