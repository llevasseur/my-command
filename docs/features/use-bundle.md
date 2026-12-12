---
type: feature
title: use-bundle
description: Do a request with the repo's bundle loaded as context — its README, standing context and pinned entries, and only the entries the request needs — then write what the work learned back into the bundle.
tags: [command, toolkit, obsidian, scratch, context]
timestamp: 2026-12-10
dirty: true
---

# use-bundle

## Summary

`/use-bundle <request>` means "given this bundle's context, do my request". A bundle is a
gitignored scratch folder that [bundle](bundle.md) turned into a vault. It holds business
context, research and plans that never reached the repo. The command loads the part of the
vault that matters, shows what it loaded and how old each entry is, does the request, and
writes what the work learned back into the vault.

Context comes only from the one vault. The run loads no repo `docs/`, no other folder, and no
other bundle, even one registered for the same repo. The one exception is opt-in: `--also`
searches other registered bundles for the request, and the home vault stays primary.

The command never writes, edits or offers to edit an `AGENTS.md` or `CLAUDE.md`, in the repo
or in the vault. A repo can hold several bundles, all gitignored, and each vault's own
`README.md` holds its conventions.

## Flags / Parameters

- `--vault <name|path>` — which bundle to use when the repo has several. A name is the vault
  folder's name, such as `tmp`. Without it the run uses the only one, or asks.
- `--also <name>[,<name>...]` — other registered bundles to search for this request. A name is
  a vault's label (`<repo folder>/<vault folder>`, such as `claude-proxy/tmp`), its repo's
  folder name, or its path. Only step 4 reads them, and nothing is written to them. Off by
  default.
- `--budget <kb>` — how much entry text to load, in KB of file size. Default 120, about 30,000
  tokens. The README and the standing context count against it first. `--also` entries share it.
- The rest is the request. With none, the run asks for one.

## Behavior

1. **Find the vault.** `my-command-tools bundle where` returns the registered vaults for the
   current repo, or the one holding the current directory. A linked worktree finds the main
   checkout's vaults. With none, the run says so, names `/bundle`, and stops. With several and
   no `--vault`, it asks once.
2. **Read the vault's `README.md`** in full. It is the vault's own conventions doc and outranks
   the command's defaults on how to file things.
3. **Load the standing context.** `bundle ls --kind context` and `bundle ls --pinned`, merged.
   These load on every run. If they are over half the budget, the newest load first.
4. **Load what the request needs.** One `bundle search` per keyword from the request, plus
   `bundle ls` filters for a kind, tag or status the request names, sent as one batch. Results
   are ranked by how many probes hit them, then by recency, and read until the budget is spent.
   The run never reads the whole vault, and never a file the CLI did not list. With `--also`,
   one `bundle search --vault <names>` per keyword joins the batch, and home-vault hits always
   rank ahead of other vaults' hits.
5. **Show what was loaded**, grouped as README, standing context and for this request: title,
   path and `updated` date per entry. Entries 30 days old or older are flagged as stale. What was
   skipped for budget, and what was looked for and not found, are named too. With `--also`, the
   request group is split by vault, and each entry from another vault is marked as not checked
   against this repo.
6. **Do the request**, citing entries by path. Where a home-vault entry and the repo disagree,
   the repo wins and the run says so. An `--also` entry describes another repo, so it is
   background only. A request that is another command, such as `/task`, is run with the
   `Skill` tool and given a summary of the loaded context.
7. **Write back** through the CLI only: a new finding with `bundle new --body-file`, a fix to a
   loaded entry with `bundle save`, missing context with `bundle gap`. Each write is committed in
   the vault's nested repo. A run that learned nothing writes nothing. Writes go only to the
   home vault, never an `--also` vault.

### The verbs it uses

| Subverb | Does |
|---|---|
| `where [<name\|path>]` | The registered vaults for this repo or holding the current directory. `vault` is set when exactly one matches; `ambiguous` when several do. |
| `ls <path> --kind context` / `--pinned` | The standing context. `pinned: true` in an entry's frontmatter pins it. |
| `search <path> <query> [--limit <n>]` | Case-insensitive full-text search over the entries `ls` lists. The browser UI calls the same function. |
| `search --vault <name>[,<name>...] <query>` | The same search over the named registered vaults, each hit tagged with `vault`, `vaultPath` and `repo`. Used only with `--also`. |
| `new <path> <kind> <title> --body-file <file> [--attach <file>]... [--pinned]` | Create and commit an entry with a written body, plus files beside it. |
| `save <path> <entry> [--body-file <file>]` | Commit an edit to one entry and set its `updated` to today. |
| `gap <path> "<text>"` | Log missing context. |

See [bundle](bundle.md) for the full verb.

### Other commands that write to a bundle

`/artifact` files its page into the repo's bundle when `bundle where` reports exactly one,
through `bundle new --attach`. With no bundle, or several, it keeps its scratch path.

## Related

- Command source: `src/commands/use-bundle.md`
- Codex skill: `skills/use-bundle/SKILL.md`
- Shared snippet for commands that write into a bundle: `src/shared/scratch-vault.md`
- Feature: [bundle](bundle.md)
- Spec: [Bundle a gitignored scratch folder as an Obsidian vault](../specs/bundle.md)
