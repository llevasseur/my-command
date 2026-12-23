---
type: reference
title: Ideas ledger (tier 2)
description: The committed fallback ledger of proposed features and commands for this repo, used when the device-wide claude-proxy ideas store is absent.
tags: [ideas, advice, process]
timestamp: 2026-08-05
dirty: true
---

# Ideas ledger (tier 2)

Proposals for features or commands worth building in **this repo**, and what a human decided about
each one. [ideate](features/ideate.md) writes here; [improve](features/improve.md) reads the
`accepted` rows.

## What this file is for

An idea is **invented**. Unlike a claude-proxy session suggestion, no rule counted it and no
transcript supports it, so it carries none of a suggestion's evidence. Two things substitute for
that, and both are required:

1. **Cited evidence authored by a person** — an `## Open questions` entry, a judge's enrichment note
   on a confirmed suggestion, a CHANGELOG entry, or an explicit `Out of scope` / `Non-goals` /
   `Deferred` / `Future work` statement. Every entry below names at least one, with paths. An idea
   citing none of these does not get written down.
2. **A recorded human sign-off** — the `accepted` status. That sign-off *is* an accepted idea's
   trace, which is why `/improve` may act on an `accepted` row and never on a `proposed` or
   `rejected` one. `/ideate` writes `proposed` and nothing else; a person moves a row on from
   there. On tier 1 that happens on claude-proxy's dashboard Advice page, and on this file it is
   an edit to the Status column.

## Why there are three tiers

The ledger resolves to the highest available store, and this file is the middle one:

1. **`<logDir>/ideas.json`** in claude-proxy, through `pnpm --silent --filter @agent-proxy/claude-server ideas`. Device-wide,
   shared across every repo on the machine.
2. **This file.** Committed markdown, so the ledger survives a machine without claude-proxy and is
   reviewable in a PR.
3. **`~/.claude/ideas/<repo-slug>.md`** — device-local, same shape as this file.

Three rules keep a waterfall safe for something used as a dedupe key:

- **Write to the highest available tier, and name the tier used.** A silently-different tier between
  two runs is how a rejected idea comes back.
- **Dedupe reads every tier that exists, not just the winning one.** A machine that gains
  claude-proxy later must not forget what this file already recorded.
- **Fall through on absence only, never on error.** An unset `CLAUDE_PROXY_STORE`, a missing store,
  a checkout with no `stacks/claude/server/package.json`, or an `ideas` CLI that is not installed all mean tier 1
  is *absent*. A tier-1 store that exists and fails to read is a **stop** — writing here behind a
  broken tier 1 forks one ledger into two that each look complete.

## The contract on these rows

- **The slug is the dedupe key** and is stable. Never propose a slug already present in any tier in
  any status — **including `rejected`**. A rejected idea returning on every run is the specific
  failure this key prevents, and the rejection reason is the most valuable row in the file.
- **Rejected rows are never deleted.** They are the record of what was already considered and turned
  down. A ledger holding only the accepted ideas cannot dedupe.
- **A `rejected` row carries its reason.** Tier 1 refuses the mark without one, because that reason
  is what a later run dedupes against; this file's `Note` column is the same record.
- **A `proposed` row is the adjudication queue**, not an unanswered question. It blocks its own slug
  from being re-proposed, so it can sit here until somebody gets to it.
- **`shipped` is set by whoever landed the PR**, with the url. An idea whose PR did not land stays
  `accepted` and comes back next run.
- **Statuses** are `proposed` → `accepted` / `rejected`, and `accepted` → `shipped`.
- **The repo is a git remote slug**, never a checkout path — the same rows may be mirrored into a
  device-wide store shared across every repo on the machine.

## Ledger

One row per idea. `Evidence` cites the file paths behind it, or `bucket/id` for a judge note.

| Slug | Title | Repo | Status | Date | Evidence | Note |
| ---- | ----- | ---- | ------ | ---- | -------- | ---- |
| _(none yet)_ | | | | | | |

## Related

- [ideate](features/ideate.md) — writes this ledger as `proposed` and exits; the sign-off happens
  after the run.
- [improve](features/improve.md) — reads the `accepted` rows and marks what shipped.
