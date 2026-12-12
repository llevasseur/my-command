---
type: feature
title: bundle
description: Turn a repo's gitignored scratch folder into a vault people browse in Obsidian or a built-in browser UI, and agents read and write through the `my-command-tools bundle` verb, with one ignore file for every reader.
tags: [command, toolkit, obsidian, scratch]
timestamp: 2026-12-10
dirty: true
---

# bundle

## Summary

Turns a gitignored scratch folder, such as `./tmp`, into a vault with two human UIs and an
agent-facing CLI. People use Obsidian or the browser UI that `my-command-tools bundle serve`
runs. Agents use the `my-command-tools bundle` verb. All three read the same files, so the
folder works with none of them running.

The folder stays local scratch: not a source of truth unless a person cites a path in it.
The command changes where agents write, never when they read.

`/bundle` plans by default and writes only with `--apply`.

## Flags / Parameters

- `<path>` — the folder to bundle. Default `./tmp`. The repo around it has to gitignore it.
- `--apply` — write the vault. Without it the run prints the plan and changes nothing.
- `--layout <preset|file>` — the kinds the vault files entries under. `default` is the only
  preset: `context`, `research`, `plans`, `artifacts`, `demos`, `prompts`, `setup`, `archive`.
  A vault made before `context` existed gets it from `init --layout default`. A file is
  a YAML holding `kinds: [a, b, c]`. A vault with its own `layout.yaml` keeps it unless this
  flag is given.
- `--no-git` — skip the nested git repo. Agent writes then have no history and no undo.
- `--target obsidian|app` — which UI the run hands over. Both write the same files.
  `obsidian` (default) ends with how to open the folder in Obsidian; `app` starts the
  browser UI and gives its URL.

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
4. **Hand over.** It reports the vault path, how to open it, and that
   [use-bundle](use-bundle.md) is how agents load it as context. It never writes or offers to
   write the repo's `AGENTS.md` or `CLAUDE.md`, and never creates one in the vault: a repo can
   hold several bundles, all gitignored.

### The verb

| Subverb | Does |
|---|---|
| `init <path> [--layout] [--map <folder>=<kind>]... [--no-git] [--dry-run]` | Scaffold the vault. Idempotent: a second run reports nothing to create or update and makes no commit. |
| `sync-ignore <path>` | Regenerate the nested `.gitignore` and Obsidian's excluded files from `.bundleignore`. |
| `where [<name\|path>]` | The registered vaults for the current repo, or holding the current directory. A linked worktree finds the main checkout's. `vault` is set when exactly one matches and `ambiguous` when several do; a name or path picks one. |
| `new <path> <kind> <title> [--tag]... [--source] [--pinned] [--body-file <file>] [--attach <file>]...` | Create `<kind>/<slug>/index.md` from the kind's template and commit it. `--body-file` replaces the template's body and keeps its frontmatter; `--attach` copies a file into the entry's folder and commits it with the entry. Every input is checked before anything is written, and an attachment `.bundleignore` would hide is refused. |
| `save <path> <entry> [--body-file <file>]` | Commit an edit to one Markdown entry and set its `updated` to today. Refuses a path `ls` does not list. Only that file is staged. |
| `ls <path> [--kind] [--status] [--tag] [--stale <days>] [--pinned]` | List entries as JSON, Markdown ones with their frontmatter. `--pinned` keeps entries with `pinned: true`. |
| `search <path> <query> [--limit <n>]` | Case-insensitive full-text search over the entries `ls` lists, one snippet per file, with each hit's kind, `updated` and size. The browser UI's search calls the same function. |
| `search --all <query>` / `search --vault <name>[,<name>...] <query>` | The same search over every registered vault, or the named ones, with no `<path>`. Opt-in: without either flag, `search` reads one vault. A name is a vault's label (`<repo folder>/<vault folder>`), its folder name, its repo's folder name, or its path. Each hit carries `vault`, `vaultPath` and `repo`, and `--limit` applies per vault. A registered vault with no `.bundleignore`, or one that is gone, is listed under `skipped`; an unmatched name is listed under `unknown`. Neither is an error. |
| `gap <path> "<text>"` | Append a dated row to `_gaps.md` and commit it. |
| `gc <path> [--top <n>] [--stale <days>]` | Report the heaviest ignored paths, files over the size ceiling, and stale entries. Deletes nothing. |
| `serve [<path>] [--port <n>] [--open]` | Run the browser UI for `<path>` and every registered vault until stopped. See [The browser UI](#the-browser-ui). |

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
| `README.md` | What the folder is and how agents read and write it. |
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
pinned: true            # optional; /use-bundle loads it on every run
---
```

`init` backfills Markdown files already under a kind folder: `kind` from the folder, `title`
from the first H1 or the filename, `created` and `updated` from the file's mtime, and
`status: active`. It keeps every key the file already has, never changes a body, and restores
the file's mtime. Files outside a kind folder are not backfilled. Non-Markdown files get no
sidecar, and `ls` lists them by path.

### The nested repo

The repo gives agent writes history and undo. It has no remote. The verb commits only what it
wrote: `init`, `sync-ignore`, `new`, `save` and `gap`. Each commit stages an explicit path list, so a
person's uncommitted edits in the vault are left alone. Edits made in Obsidian are not
committed.

Before a backfill, `init` commits the files as they were (`commits.baseline`), so the backfill
commit can be reverted.

These commits are made with signing off and hooks skipped, and with a fallback identity on a
device that has none. The repo is local scratch history, and a signing prompt on every agent
write would make it unusable.

### How agents use a vault

The vault's own `README.md` states its agent conventions. [use-bundle](use-bundle.md) reads
it, loads the `context/` entries and every entry with `pinned: true`, searches for what a
request needs, and writes back through `new`, `save` and `gap`. Nothing is added to the repo's
`AGENTS.md` or `CLAUDE.md`: a repo can hold several bundles, and every one is gitignored.

### The browser UI

`my-command-tools bundle serve [<path>]` starts a read-only web UI on `127.0.0.1`. Inside the
MyCommand repo, `pnpm bundle:ui` runs it and opens the browser. It serves `<path>` and every
vault in the device registry, so one server covers every repo that has a vault.

| View | Shows |
|---|---|
| Entries | Every entry, grouped by kind, with its title, tags, status and age. The sidebar filters by kind, status, tag, age in days, and title or path. |
| File | The entry rendered: Markdown (frontmatter stripped and shown as chips), HTML in a sandboxed frame, CSV as a table, JSON pretty-printed, images inline, other text as-is. Beside it, every nested-repo commit that touched the file. |
| Search | Full-text search over the files the ignore rules let through, with the matching line. |
| Gaps | The rows of `_gaps.md`, newest first. |
| Cleanup | The `gc` report: ignored paths by size, files over 50 MB, stale entries. Nothing is deleted. |
| History | The nested repo's commits. |

A vault switcher in the header lists every registered vault; one with no `.bundleignore` is
listed and marked as not a bundle yet.

The page works down to a 375px viewport. Below 760px the sidebar folds behind a ☰ button and
search takes its own row. When `main` is narrower than 780px, provenance moves below the
entry instead of beside it.

| Key | Does |
|---|---|
| `/` | Focus search |
| `j` `↓` · `k` `↑` | Next · previous row in a list |
| `Enter` | Open the selected row |
| `Esc` `u` `Backspace` | Back to the list |
| `1`–`4`, or `g` then `e` `g` `c` `h` | Entries, Gaps, Cleanup, History |
| `?` | Show the shortcut list |

No shortcut fires while focus is in a field. `Esc` there leaves the field instead. Shortcuts
also stop while focus is inside an HTML entry's sandboxed frame; click outside it to use them
again.

The server is zero-dependency Node, like the rest of the toolkit, so it runs from every
install path with nothing built. It reads through the verb's own functions, so it applies
`.bundleignore` exactly as `ls` does:

- **Only files the ignore rules let through are served.** A path is looked up in the filtered
  walk by exact match, so `..`, an absolute path, an ignored file and a missing one all get
  the same 404.
- **It binds `127.0.0.1` and answers only a `Host` of `127.0.0.1` or `localhost`**, which
  shuts out DNS rebinding from another page.
- **It has no write route.** Writing stays with the CLI, which commits what it writes.
- **An HTML artifact runs in a `sandbox allow-scripts` frame**, so its scripts cannot read the
  server's responses or the page around it.

The port is `--port`, then `$PORT`, then 4317, then any free port when that one is taken.
The first output line gives the URL. The server stops on Ctrl-C or SIGTERM.

The repo's run contract boots this server, so `/verify` and `/task` exercise it when a change
touches `src/toolkit/verbs/bundle.mjs` or `src/toolkit/lib/bundle-*.mjs`.

### Gaps

`_gaps.md` records friction Obsidian and the CLI did not cover: no view across vaults, file
types that do not render, an edit the browser UI cannot make. The browser UI covers the
first gaps the spec predicted: a view across vaults, rendering, cleanup and provenance.

## Related

- Command source: `src/commands/bundle.md`
- Codex skill: `skills/bundle/SKILL.md`
- Verb: `src/toolkit/verbs/bundle.mjs`, tests in `src/toolkit/verbs/bundle.test.mjs`
- Browser UI: `src/toolkit/lib/bundle-server.mjs` and `src/toolkit/lib/bundle-page.mjs`,
  tests in `src/toolkit/lib/bundle-server.test.mjs`
- Spec: [Bundle a gitignored scratch folder as an Obsidian vault](../specs/bundle.md) — the
  design record
- Feature: [use-bundle](use-bundle.md)
- Spec: [Command toolkit](../specs/command-toolkit.md)
- Spec: [Adding a command](../specs/adding-a-command.md)
