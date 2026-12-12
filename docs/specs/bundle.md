---
type: spec
title: Bundle a gitignored scratch folder as an Obsidian vault
description: Design record for the /bundle command and `my-command-tools bundle` verb that turn a repo's gitignored scratch folder (such as ./tmp) into an Obsidian vault agents can read and write, and that log the gaps a later custom UI and API would fill.
tags: [proposal, command, toolkit, obsidian, scratch]
timestamp: 2026-12-10
dirty: true
---

# Bundle a gitignored scratch folder as an Obsidian vault

## Summary

Many repos keep a gitignored `./tmp` for research, plans, demos and agent output. It grows
until nobody can find anything in it. Agents only read it when a person cites a path, and
that should stay true: the folder is not a source of truth unless someone says so.

`/bundle <path>` turns such a folder into an **Obsidian vault with an agent-facing CLI**.
Obsidian is the human UI. The `my-command-tools bundle` verb is the agent API. Both read
the same files, so the folder works with neither running. Friction that neither covers is
logged as a **gap**. A custom TanStack Start UI and API (`--target app`) gets built later,
and only for gaps that keep recurring.

Phase 1 and the browser UI are both built. [bundle](../features/bundle.md) is the current
contract. This file is the design record, and
[Implementation notes](#implementation-notes) lists where the build differs from it.

## Evidence

One real `tmp/` (in `enterprise-dsf-va-akka-orchestrator`) at the time of writing:

- 30 top-level entries, about 23,500 files, 1.4 GB.
- `remotion/node_modules` is 1.1 GB of that. The useful content is a few hundred files.
- Folder names are ad hoc: `research`, `plans`, `artifacts`, `demos`, `prompts`, `setup`,
  `testing`, `workflow` and others.
- It contains a `.env`. The tooling must never index, render or commit it.

The problem is missing metadata and noise, not missing navigation.

## Goals

1. One command makes any gitignored folder navigable by a person (in Obsidian) and an
   agent (through the CLI), across many repos.
2. Hard excludes (secrets, dependency trees, build output) apply to every reader from one
   file.
3. Agent writes are recorded and can be undone.
4. The on-disk shape is the contract, so a later `--target app` reads the same vault
   without a migration.
5. Gaps get recorded as they happen, so the decision to build a custom UI rests on evidence.

## Non-goals (phase 1)

- The TanStack Start UI and API (`--target app`). Specified only as a later phase.
- Obsidian community plugins, including Local REST API. Core plugins only.
- An MCP server. Agents call the CLI from the shell.
- Moving or deleting existing files without an explicit, reviewed mapping.
- Pushing the vault anywhere. The nested repo has no remote.

## Shape

The repo splits commands this way ([command toolkit](command-toolkit.md)): the command makes
the judgment calls, and the toolkit verb does deterministic file and git work and returns
JSON.

### `/bundle` command (judgment)

```
/bundle [<path>] [--target obsidian] [--layout <preset|file>] [--no-git] [--apply]
```

- `<path>` defaults to `./tmp`. It must be gitignored by the parent repo. If it is not,
  stop and say so. Never edit the parent `.gitignore` without asking.
- With no `--apply`, it runs `my-command-tools bundle init --dry-run` and presents the plan:
  files to create, existing folders that fit no layout kind, frontmatter to backfill, and
  heavy ignored paths. Nothing changes.
- With `--apply`, it runs the plan. For unmapped folders it **proposes** a folder → kind
  mapping and asks before it moves anything.
- It closes with the vault path and how to open it in Obsidian. It writes nothing into the
  repo's agent instructions (see [Agent contract](#agent-contract)).

`--target` accepts only `obsidian` in phase 1. Reserve `app` for phase 2 and reject it with
a clear message.

### `my-command-tools bundle` verb (deterministic)

| Subverb | Does |
|---|---|
| `init <path> [--layout] [--no-git] [--dry-run]` | Scaffold the vault (below). Idempotent: re-running changes nothing that already matches. |
| `sync-ignore <path>` | Regenerate the Obsidian excluded-files list and the nested `.gitignore` from `.bundleignore`. |
| `new <path> <kind> <title> [--tag] [--source]` | Create `<kind>/<slug>/index.md` from the kind's template. Commit it in the nested repo. Print the path. |
| `ls <path> [--kind] [--status] [--tag] [--stale <days>]` | List entries with frontmatter as JSON. Honors `.bundleignore`. |
| `gap <path> "<text>"` | Append a dated row to `_gaps.md`. |
| `gc <path>` | **Report only**: the biggest ignored paths and stale entries. Never deletes. |

Every subverb honors `.bundleignore` before it touches a file. It returns JSON on stdout,
like every other verb.

## What `init` writes

| Path (relative to the vault) | Purpose |
|---|---|
| `.bundleignore` | gitignore-syntax hard excludes. The single source for every reader. |
| `.gitignore` | Generated from `.bundleignore`, so the nested repo never commits a secret. |
| `.obsidian/app.json` | `userIgnoreFilters` generated from `.bundleignore`. |
| `.obsidian/core-plugins.json` | Enables Bases and Templates. Check the format against the installed Obsidian version. |
| `.obsidian/templates.json` | Points the Templates plugin at `_templates`. |
| `layout.yaml` | The kinds this vault uses, copied from the preset. |
| `<kind>/` | One folder per kind. |
| `_templates/<kind>.md` | Frontmatter skeleton per kind. |
| `_index.base` | Bases view: entries grouped by `kind`, filtered by `status`, sorted by `updated`. |
| `_gaps.md` | Gap log, with frontmatter and an empty table. |
| `README.md` | What this folder is and how agents read and write it. |
| `.git/` | Nested repo, unless `--no-git`. Not a submodule. No remote. |

It also adds a device-wide registry entry `{ repo, path, createdAt }`, so a later cross-repo
tool can find every vault. See [Open questions](#open-questions) for its location.

### Default `.bundleignore`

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

Add a size ceiling too: files over 50 MB are excluded unless a rule matches them with `!`.

Obsidian's excluded files take path prefixes and `/regex/` entries, not gitignore globs.
Convert a plain directory or file rule to a prefix. Convert anything with a wildcard to a
regex. Write a unit test for each rule shape.

### Default layout preset

This preset comes from the folders the evidence repo already uses:

```yaml
kinds: [research, plans, artifacts, demos, prompts, setup, archive]
```

`--layout <file>` takes a custom YAML with the same shape. Presets live with the verb.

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

`init` backfills frontmatter on existing `.md` files: `kind` from the top folder, `title`
from the first H1 or the filename, and `created` from the file mtime. In dry-run it only
reports. It never changes a file's body. Non-Markdown files get no sidecar in phase 1, and
`ls` lists them by path.

## Agent contract

The vault's own `README.md` carries the contract. Nothing is added to the repo's `AGENTS.md`
or `CLAUDE.md`, and no `AGENTS.md` is created inside the vault: a repo can hold several
bundles, all gitignored, so a line in the repo's instructions would name one of them and go
stale.

Agents read a vault only when a person cites a path in it or runs `/use-bundle`. See
[Reading a vault as context](#reading-a-vault-as-context).

## Gaps Obsidian is expected to leave

Each one is a hypothesis to confirm through `_gaps.md`, not a phase-1 deliverable:

1. **Cross-repo view.** Each vault is separate, and Obsidian has no search across vaults.
2. **Rendering.** `.html` artifacts, CSV and JSON don't render natively.
3. **Size and cleanup.** `gc` reports, but nothing shows it in a UI.
4. **Provenance.** Which agent or session wrote what. The nested git log has the data, but
   nothing shows it.
5. **Agent access with Obsidian closed.** The CLI covers this. Log a gap if it falls short.

## Phase 2: `--target app`

Built in the same change as phase 1, without waiting on gap evidence; see
[Implementation notes](#implementation-notes) for how it differs from this text.

This phase is a single reusable viewer, not an app per folder. It is TanStack Start, and
its server functions are the Node backend. It reads the registry, `.bundleignore`, frontmatter
and nested git history, adds one renderer per file type, and gives a per-repo switcher. Build
it only after about two weeks of `_gaps.md` entries, and only for gaps that recur.

## Acceptance criteria

1. `/bundle ./tmp` with no flags changes nothing. It prints a plan that names files to
   create, unmapped folders, frontmatter to backfill and the heavy ignored paths.
2. `/bundle ./tmp --apply` on a fresh folder produces every path in
   [What `init` writes](#what-init-writes). Running it twice produces no diff.
3. The folder opens in Obsidian with Bases and Templates enabled. `_index.base` lists
   entries, and nothing that `.bundleignore` matches shows up in search or the file tree.
4. A `.env` in the folder never shows up in `ls`, in Obsidian, or in any commit of the
   nested repo.
5. `bundle new` creates a templated entry and commits it. `git -C tmp log` shows the commit.
6. `bundle gap` appends a dated row to `_gaps.md`.
7. `bundle gc` lists `node_modules` trees and their sizes and deletes nothing.
8. If `<path>` is not gitignored by the parent repo, `/bundle` stops before it writes.
9. `--target app` is rejected with a message that names phase 2.

## Build checklist

Follow [Adding a command](adding-a-command.md) in full. The pieces this change needs:

- `src/commands/bundle.md`, then `./scripts/build-plugin.sh`.
- `skills/bundle/SKILL.md` (Codex translation).
- `docs/features/bundle.md`, then `okq --bundle docs index`.
- `src/toolkit/verbs/bundle.mjs` plus `bundle.test.mjs`. Cover the ignore conversion,
  idempotent `init`, `.env` exclusion and the `gc` no-delete guarantee.
- Add a row to the verb table in [Command toolkit](command-toolkit.md).
- README tables and a CHANGELOG entry.
- Gates: `pnpm run check:commands`, `pnpm test`, `okq --bundle docs validate`.

When the build lands, move the durable parts of this spec into `docs/features/bundle.md`.
Keep this file as the design record or delete it.

## Implementation notes

Where the build differs from the text above:

- **Ignore conversion.** A bare rule such as `node_modules/` becomes an Obsidian regex, not a
  prefix. gitignore matches it at any depth, and a prefix would hide only the top-level one,
  which fails acceptance criterion 3 for the evidence repo's `remotion/node_modules`. Only a
  rule pinned to the root with no wildcard becomes a prefix.
- **Backfill.** It also adds `updated` and `status: active`. Without them a backfilled entry
  drops out of the `_index.base` views, which filter on `status` and sort on `updated`.
- **`init --map <folder>=<kind>`.** A flag the table does not list. It is how the command
  carries out a reviewed move, so the file work stays in the verb.
- **Baseline commit.** `init` commits the files it is about to backfill before it changes
  them, so the backfill can be reverted.
- **Nested repo commits** are made with signing off and hooks skipped.
- **Parent check.** The verb refuses the write itself, and `init --target app` is refused in
  the verb too, so criteria 8 and 9 hold for a direct CLI call.
- **Checked against Obsidian 1.15.1.** Run on this repo's own `./tmp`: Bases and Templates
  load enabled, the seven templates list, `_index.base` returns the entries grouped by kind,
  and a search for a marker word present in an entry, an ignored `node_modules` readme and
  an ignored `.pem` returns only the entry. `init` seeds `core-plugins.json` and
  `app.json` byte for byte as Obsidian writes them, so a first launch leaves the nested repo
  clean.
- **Obsidian's excluded files do not hide a path from the file list.** They cover search, the
  graph and link suggestions; the excluded `node_modules` readme still appears in the vault's
  files. Criterion 3's file-tree half holds only for what Obsidian already hides, such as
  dotfiles and file types it does not open.
- **Parent ignore.** `tmp/*` with a kept `tmp/.gitkeep` counts as ignoring the folder, since
  this repo itself is set up that way.

- **Phase 2 is a zero-dependency server, not TanStack Start.** `bundle serve` is plain Node
  `http` and one self-contained page, inside the toolkit. The toolkit ships as raw `.mjs` to
  every install path with no build step, so a framework that needs a build and dependencies
  would not exist in a plugin install. It covers what this section asked for: the registry,
  `.bundleignore`, frontmatter, nested git history, a renderer per file type, and a vault
  switcher. It is read-only.
- **It was built without the two weeks of gap evidence.** The gaps it leaves are recorded in
  the PR that built it, to be confirmed in `_gaps.md` as they recur.
- **`--target app` scaffolds the same files as `obsidian`** and then starts the UI, so
  criterion 9 is replaced: an unknown target is refused before any write.

## Reading a vault as context

`/use-bundle <request>` means "given this bundle's context, do my request". It feeds the
business context a request needs before the work starts. See [use-bundle](../features/use-bundle.md).

1. `bundle where` finds the vault from the device registry: the vaults registered for the
   current repo (from a linked worktree too), or the one holding the current directory. Several
   can match; the command takes `--vault` or asks.
2. The vault's `README.md` is read first. It is the vault's own conventions doc.
3. Standing context loads on every run: entries of the `context` kind, added to the default
   layout for this, and any entry with `pinned: true`.
4. Request-relevant entries come from `bundle ls` filters and `bundle search`, the CLI form of
   the browser UI's full-text search. Both apply `.bundleignore`. Loading stops at a token
   budget; the whole vault is never read.
5. The run lists what it loaded with each entry's `updated` date and flags entries 30 or more
   days old.
6. It does the request.
7. It writes back: `bundle new --body-file` for a finding, `bundle save` for an edit to an
   entry, `bundle gap` for missing context.

Scope: a run reads only its own vault, never the repo's `docs/` or another folder as context.

### Reading across bundles, opt-in

The device registry already lists every vault. Reading more than one is opt-in, and a run
with no opt-in flag behaves exactly as above.

- **`bundle search --all <query>` or `--vault <name>[,<name>...] <query>`** runs the
  per-vault search over every registered vault, or the named ones. It applies the same
  `.bundleignore` filtering. A name is the vault's label (`<repo folder>/<vault folder>`), its
  folder name, its repo's folder name, or its path; most vaults are named `tmp`, so the folder
  name alone rarely picks one. Each hit carries `vault`, `vaultPath` and `repo`. A registered
  vault with no `.bundleignore`, or one that no longer exists, is listed under `skipped` and
  not searched, and an unmatched name is listed under `unknown`. Neither is an error.
- **`/use-bundle --also <name>[,<name>...]`** adds those searches to step 4. The home vault
  stays primary: its hits rank first under the same budget, and its standing context and pinned
  entries are the only ones loaded. The loaded list groups entries by vault.
- **The repo-wins rule covers the home vault only.** An entry from another vault describes
  another repo, so it is labelled as not checked against this one.
- **Writes go only to the home vault.** No subverb writes across vaults, and `/use-bundle`
  logs a wrong entry in another vault as a `gap` in its own.

Not opt-in, and still out of scope: a device-level vault that belongs to no repo, and loading
another vault's README or standing context.

Commands that produce scratch output file it into the vault when `bundle where` finds exactly
one, through a shared snippet; `/artifact` does, with `--attach` for its HTML page.

## Open questions

Defaults are given, so `/task` can proceed without blocking.

- **Registry location.** Default: `~/.claude/my-command/bundles.json`, beside the other
  device state the toolkit keeps under `~/.claude`.
- **Auto-commit scope.** Default: commit only toolkit writes (`new`, `gap`, `init`). Edits
  a person makes in Obsidian are not auto-committed.
- **Ignore filename.** `.bundleignore` follows the command name. Rename it if the command
  name changes.
- **Does `.obsidian/` belong in the nested repo?** Default: yes, except
  `workspace*.json`, which is per-session UI state.
