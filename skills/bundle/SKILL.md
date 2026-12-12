---
name: bundle
description: Turn a repository's gitignored scratch folder (such as ./tmp) into an Obsidian vault that agents read and write through `my-command-tools bundle`. Plans by default; writes only with --apply.
---

# Bundle

Turn a gitignored scratch folder into a vault with two human UIs and an
agent-facing CLI. Obsidian, or the browser UI `my-command-tools bundle serve`
runs, is for people; `my-command-tools bundle` is the agent API. All three read
the same files, so the folder works with none of them running.

The folder stays local scratch. It is not a source of truth unless a person
cites a path in it. This workflow changes where agents write, never when they
read.

The run plans by default and writes only with `--apply`. The verb does every
file and git operation and answers in JSON on stdout. This workflow makes the
judgment calls: whether the plan is right, and which folder belongs under which
kind.

## Input

Parse leading flags and the optional path out of the user's arguments.

- `<path>` — the folder to bundle. Default `./tmp`. The repository around it has
  to gitignore it.
- `--apply` — write the vault. Without it the run prints the plan and changes
  nothing.
- `--layout <preset|file>` — the kinds the vault files entries under. `default`
  is the only preset: `context`, `research`, `plans`, `artifacts`, `demos`,
  `prompts`, `setup`, `archive`. A file is a YAML holding `kinds: [a, b, c]`. A vault with
  its own `layout.yaml` keeps it unless this flag is given.
- `--no-git` — skip the nested git repository. Agent writes then have no history
  and no undo; say so in the report.
- `--target obsidian|app` — which UI the run hands over. Both write the same
  files. `obsidian`, the default, ends with how to open the folder in Obsidian;
  `app` ends by starting the browser UI.

## Plan, and check the folder is ignored

Run the plan as one shell call. It writes nothing, whatever the flags:

```bash
my-command-tools bundle init <path> --dry-run [--layout <value>] [--no-git] [--target <value>]
```

Read the JSON before anything else:

- `blocked` is not null: the repository in `parent.repo` does not gitignore the
  folder. Stop before any write. Name the line that would fix it (`<path>/` in
  that repository's `.gitignore`) and ask whether to add it. Do not edit that
  file without the answer, and do not continue until the plan reports
  `blocked: null`.
- `parent.repo` is null: the folder is in no git repository, so there is nothing
  for it to leak into. Carry on and say so.
- Exit code 2: a usage error, such as an unknown `--target` or an unreadable layout.
  Relay its `error` and stop.

## Present the plan

Show four short lists in this order, leaving out an empty one except the last:

1. Files to create, from `create`: the ignore files, the `.obsidian/` config,
   `layout.yaml`, one folder and one template per kind, `_index.base`,
   `_gaps.md`, `README.md`, and `.git/` unless `--no-git`. Name `update`
   separately; those files exist and would be regenerated.
2. Folders that fit no kind, from `unmapped`. For each, propose one kind with a
   one-clause reason, or propose leaving it in place. List a folder's top level
   first when its name does not settle it. A folder of code, a cloned
   repository, or a build workspace stays where it is, because moving it breaks
   whatever runs from that path.
3. Frontmatter to backfill, from `backfill`: a count per kind and the keys being
   added. The backfill adds `kind` from the folder, `title` from the first
   heading or the filename, `created` and `updated` from the file's age, and
   `status: active`. It keeps every key a file already has and never changes a
   body.
4. Heavy ignored paths, from `heavy.paths` with sizes in MB or GB, then
   `oversized`, the files over 50 MB excluded on size alone. Nothing is deleted.

If `unconverted` is not empty, name the `!` rules Obsidian cannot express.

Without `--apply` the run ends here. Say that nothing changed, give the
invocation that applies this plan, and go to the closing turn.

## Apply

Only with `--apply`.

Settle the moves first. Ask one question covering every proposed mapping: move
as proposed, move some, or move none. Nothing moves without that answer. An
unmapped folder left in place stays readable, and `ls` still lists its files.

Then run it, with one `--map <folder>=<kind>` per approved move:

```bash
my-command-tools bundle init <path> [--layout <value>] [--no-git] [--map <folder>=<kind>]...
```

A move puts `<folder>/` at `<kind>/<folder>/`. The verb refuses a move whose
destination exists and changes nothing when it refuses.

Read the result. `create` and `update` are what was written.
`commits.baseline` is the backfilled files as they were before the backfill and
`commits.init` is the vault itself, so either can be reverted in the nested
repository. `registry.added` says whether the vault was newly recorded in the
device-wide list of vaults. A second `init` reports empty `create` and `update`
and a null `commits.init`; run it only if something looks off.

## Hand the vault over

Report, in this order:

1. The absolute vault path, and what was written or moved.
2. How to open it. With `--target obsidian`: in Obsidian, "Open folder as
   vault" on that path; Bases and Templates are switched on, `_index.base` lists
   entries by kind, and `_templates/` holds one template per kind. With
   `--target app`: start `my-command-tools bundle serve <path> --open` as a
   long-running background shell command, read the URL from its first output
   line (`http://127.0.0.1:4317` unless that port was taken), and give it. It
   serves this vault and every registered one, read-only, until stopped.
3. How agents use it: the `use-bundle` skill loads the vault's README, its
   `context/` entries and its pinned ones, plus what a request needs, then does
   the request. The vault's own `README.md` carries its agent conventions. Do not
   write or offer to write a line into the repository's `AGENTS.md` or
   `CLAUDE.md`, and do not create one inside the vault: a repository can hold
   several bundles, and every one of them is gitignored.
4. What the vault does not cover, in one or two lines: Obsidian's excluded files
   hide a path from search, the graph and link suggestions rather than from
   every view, and edits made in Obsidian are not committed to the nested
   repository.

## Rules

- The verb enforces the gitignore check on every write. Do not work around it.
- `.bundleignore` is the one hard-exclude list. The nested `.gitignore` and
  Obsidian's excluded files are generated from it. After editing it, run
  `my-command-tools bundle sync-ignore <path>`. Do not hand-edit the generated
  files.
- Do not open, print or commit a `.env`, a key file, or anything else
  `.bundleignore` matches. Sizes and paths of ignored directories are fine;
  contents are not.
- Working in a vault afterwards uses the same verb: `bundle new <path> <kind>
  "<title>" [--body-file <file>]` creates `<kind>/<slug>/index.md` from the
  kind's template and commits it; `bundle save <path> <entry>` commits an edit to
  one entry and stamps its `updated`; `bundle ls <path>` lists entries with their
  frontmatter, filtered by `--kind`, `--status`, `--tag`, `--pinned` or
  `--stale <days>`; `bundle search <path> "<words>"` searches their text;
  `bundle where` finds this repository's vaults; `bundle gap <path> "<text>"`
  appends a dated row to `_gaps.md`; `bundle gc <path>` reports the heaviest
  ignored paths and stale entries and deletes nothing.
- A vault made before the `context` kind existed gets it with
  `my-command-tools bundle init <path> --layout default`, which adds the folder
  and its template and keeps everything else.
- Log a gap when the vault falls short: a file type that does not render, a
  search that needed two vaults, a question the git log could answer and nothing
  showed.
- The nested repository has no remote and none is added here. Do not push it or
  register it as a submodule.

## Closing turn

Close the run in a text-only turn: one final message with text and zero tool
calls, sent after the last tool call returns. Only such a message records an
outcome. How the run ends depends on how it was invoked:

- Invoked directly by the user, or dispatched as a subagent: close in a
  text-only turn.
- Invoked inline by another workflow in the same session: this run hands back
  without spending a text-only turn. Write the report and the return marker as
  text in the same message as the invoker's next tool call; a text-only turn
  there would strand the invoker's remaining steps.

In every case:

- Anchor the ending before the first tool call: add "close the run in a
  text-only turn" (inline: "hand back to the invoking workflow in its next
  turn") to the todo list as its own last item. Mark it done in the same turn as
  the last real work, never in a tool call of its own.
- Every exit goes through this step: shipped, nothing to do, a gate failing,
  blocked, refused, or waiting for an answer. A run that stopped early says
  where it stopped and what is on the branch.
- The first line states the outcome on its own. Detail follows.
- Lead with whether anything was written: a plan-only run says so and names
  the `--apply` invocation, and an applied run names the vault path and the
  nested repository's commit.
- The last line, alone and written exactly once, is `RETURN` and the name this
  run was invoked under.
- User messages, and recap prompts or notices after a compaction, get a
  text-only reply before any more tool calls. A compaction boundary is a
  checkpoint, not an ending: say where the run stands, and restore the anchor
  if it was lost.
- After a message to another agent or a subagent's result returns, close in a
  message of your own. Their output is not this turn.

## Step marker

Open the first message of each step with `STEP <n>/<N>`: `<n>` copied from the
step heading as written (`1.5` stays `1.5`), `<N>` the number of step headings.
Write it once per entry, a re-entry after a correction included, and still name
the step in prose.
