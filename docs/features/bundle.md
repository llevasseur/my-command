---
type: feature
title: bundle
description: Turn a repo's gitignored scratch folder into an Obsidian vault that agents read and write through the `my-command-tools bundle` verb, with one ignore file for every reader.
tags: [command, toolkit, obsidian, scratch]
timestamp: 2026-12-10
dirty: true
---

# bundle

## Summary

Turns a gitignored scratch folder, such as `./tmp`, into an Obsidian vault with an
agent-facing CLI. Obsidian is the human UI. The `my-command-tools bundle` verb is the agent
API. Both read the same files, so the folder works with neither running.

The folder stays local scratch: not a source of truth unless a person cites a path in it.
The command changes where agents write, never when they read.

`/bundle` plans by default and writes only with `--apply`.

## Flags / Parameters

- `<path>` — the folder to bundle. Default `./tmp`. The repo around it has to gitignore it.
- `--apply` — write the vault. Without it the run prints the plan and changes nothing.
- `--layout <preset|file>` — the kinds the vault files entries under. `default` is the only
  preset: `research`, `plans`, `artifacts`, `demos`, `prompts`, `setup`, `archive`. A file is
  a YAML holding `kinds: [a, b, c]`. A vault with its own `layout.yaml` keeps it unless this
  flag is given.
- `--no-git` — skip the nested git repo. Agent writes then have no history and no undo.
- `--target obsidian` — the only target. `--target app` is refused with a message naming
  phase 2.

## Behavior

### The command

1. **Plan.** `my-command-tools bundle init <path> --dry-run` writes nothing and reports the
   files to create, the folders that fit no kind, the frontmatter to backfill, and the
   heaviest ignored paths.
2. **Stop if the folder is not ignored.** When the plan's `blocked` is set, the parent repo
   does not gitignore the folder. The command stops before any write and asks before it
   touches the parent `.gitignore`.
3. **Apply, with `--apply`.** For folders that fit no kind it proposes a folder → kind
   mapping and asks once. Each approved move is passed as `--map <folder>=<kind>` and lands
   at `<kind>/<folder>/`. Nothing moves without that answer.
4. **Hand over.** It reports the vault path, how to open it in Obsidian, and the agent
   contract line for the repo's agent instructions. It edits that file only on a yes.

### The verb

| Subverb | Does |
|---|---|
| `init <path> [--layout] [--map <folder>=<kind>]... [--no-git] [--dry-run]` | Scaffold the vault. Idempotent: a second run reports nothing to create or update and makes no commit. |
| `sync-ignore <path>` | Regenerate the nested `.gitignore` and Obsidian's excluded files from `.bundleignore`. |
| `new <path> <kind> <title> [--tag]... [--source]` | Create `<kind>/<slug>/index.md` from the kind's template and commit it. |
| `ls <path> [--kind] [--status] [--tag] [--stale <days>]` | List entries as JSON, Markdown ones with their frontmatter. |
| `gap <path> "<text>"` | Append a dated row to `_gaps.md` and commit it. |
| `gc <path> [--top <n>] [--stale <days>]` | Report the heaviest ignored paths, files over the size ceiling, and stale entries. Deletes nothing. |

Every subverb reads `.bundleignore` before it touches a file and prints JSON on stdout.
`init` refuses to write when the folder sits in a git repo that does not ignore it. Both
`tmp/` and `tmp/*` with a kept `tmp/.gitkeep` count as ignoring it. Every other subverb
refuses a folder with no `.bundleignore`.

### What `init` writes

| Path (relative to the vault) | Purpose |
|---|---|
| `.bundleignore` | gitignore-syntax hard excludes. The single source for every reader. |
| `.gitignore` | Generated from `.bundleignore`, plus `.obsidian/workspace*.json` and each file over the size ceiling. |
| `.obsidian/app.json` | `userIgnoreFilters` generated from `.bundleignore`. Other keys are kept. |
| `.obsidian/core-plugins.json` | Bases and Templates switched on. An existing file keeps its other switches, in either the object or the older array form. |
| `.obsidian/templates.json` | Points the Templates plugin at `_templates`. |
| `layout.yaml` | The kinds this vault uses. |
| `<kind>/` | One folder per kind. |
| `_templates/<kind>.md` | Frontmatter skeleton per kind, using the `{{title}}` and `{{date}}` placeholders Obsidian's Templates plugin fills. |
| `_index.base` | Bases view: entries grouped by `kind`, with Active, Stale and All views sorted by `updated`. |
| `_gaps.md` | Gap log, with frontmatter and an empty table. |
| `README.md` | What the folder is and the agent contract. |
| `.git/` | Nested repo, unless `--no-git`. Not a submodule. No remote. |

Seeded files (`.bundleignore`, the templates, `_index.base`, `_gaps.md`, `README.md`,
`templates.json`, `layout.yaml`) are written once and never overwritten, so a person's edits
survive a re-run. The two files generated from `.bundleignore` are regenerated.

`init` also records `{ repo, path, createdAt }` in a device-wide registry at
`~/.claude/my-command/bundles.json` (under `$CLAUDE_CONFIG_DIR` when set), once per vault.

### Excludes

The default `.bundleignore`:

```
node_modules/
.env
.env.*
*.pem
*.key
*.p12
.DS_Store
dist/
build/
.next/
.turbo/
.git/
```

Files over 50 MB are excluded too, unless a `!` rule names them. No glob expresses a size, so
`sync-ignore` writes each oversized path into the generated files by name.

Obsidian's excluded files take path prefixes and `/regex/` entries, not gitignore globs:

- A rule pinned to the root with no wildcard (`/dist/`, `plans/private.md`) becomes a prefix.
- Every other rule becomes a regex. That includes a bare `node_modules/`: gitignore matches
  it at any depth, and a prefix would hide only the top-level one.
- A `!` rule has no Obsidian form. `init` and `sync-ignore` report it under `unconverted`.

Obsidian applies excluded files to search, the graph and link suggestions. It does not remove
a path from every view, so the CLI and the nested `.gitignore` are the hard boundary.

### Frontmatter

```yaml
---
kind: research          # one of layout.yaml kinds
title: APIM auth flow
tags: [apim, auth]
status: active          # active | stale | archived
source: <session id, PR URL, or URL>   # optional
created: 2026-12-10
updated: 2026-12-10
canonical: false        # true only when a person cites it as a source of truth
---
```

`init` backfills Markdown files already under a kind folder: `kind` from the folder, `title`
from the first H1 or the filename, `created` and `updated` from the file's mtime, and
`status: active`. It keeps every key the file already has, never changes a body, and restores
the file's mtime. Files outside a kind folder are not backfilled. Non-Markdown files get no
sidecar, and `ls` lists them by path.

### The nested repo

The repo gives agent writes history and undo. It has no remote. The verb commits only what it
wrote: `init`, `sync-ignore`, `new` and `gap`. Each commit stages an explicit path list, so a
person's uncommitted edits in the vault are left alone. Edits made in Obsidian are not
committed.

Before a backfill, `init` commits the files as they were (`commits.baseline`), so the backfill
commit can be reverted.

These commits are made with signing off and hooks skipped, and with a fallback identity on a
device that has none. The repo is local scratch history, and a signing prompt on every agent
write would make it unusable.

### Agent contract

One line for each repo's agent instructions:

> `./tmp` is a local scratch vault, not a source of truth unless a person cites a path in it.
> Write session artifacts with `my-command-tools bundle new ./tmp <kind> "<title>"`.

### Gaps

`_gaps.md` records friction Obsidian and the CLI did not cover: no view across vaults, file
types that do not render, cleanup with no UI, provenance nothing displays. A custom viewer
(`--target app`) is a later phase, built only for gaps that keep recurring.

## Related

- Command source: `src/commands/bundle.md`
- Codex skill: `skills/bundle/SKILL.md`
- Verb: `src/toolkit/verbs/bundle.mjs`, tests in `src/toolkit/verbs/bundle.test.mjs`
- Spec: [Bundle a gitignored scratch folder as an Obsidian vault](../specs/bundle.md) — the
  design record, including phase 2
- Spec: [Command toolkit](../specs/command-toolkit.md)
- Spec: [Adding a command](../specs/adding-a-command.md)
