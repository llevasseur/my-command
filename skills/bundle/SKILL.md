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

Close the run in a text-only turn: one final message carrying text and zero tool
calls, sent after the last tool call returns rather than alongside it. A run's
outcome is recorded only from a message with no tool call in it, so ending on one
— or bundling the report into one — records no outcome at all. Every ending owes
that turn, including one that stops early, is blocked, or hands work back to an
invoking workflow. Lead with whether anything was written: a plan-only run says
so and names the `--apply` invocation, and an applied run names the vault path
and the nested repository's commit.

Which turn that is depends on how this run was invoked, and there are exactly
three cases. Invoked directly by the user, this is the outermost run and it
closes in a text-only turn as above. Invoked inline by another workflow in the
same session, as a step of that invoker's own pipeline, it hands back without
spending a text-only turn: the report and the return marker go out as text in
the same message that carries the invoker's next tool call, so the turn
continues into the invoker's next step instead of returning control to the user.
A text-only turn there ends the whole assistant turn and strands every step the
invoker still owes. Dispatched as a subagent, it closes in its own text-only
turn like an outermost run, because its final message is a report to the parent
session rather than a turn in the parent's conversation. The return marker is
written exactly once in all three cases, alone on the last line of the message
that hands control back — never weakened, deferred to a later message, or
dropped because the turn continues.

Anchor that turn before the first tool call: put "close the run in a text-only
turn" in the todo list as its own final item, because the todo list is live
session state that a compaction carries forward and this prompt is not. Resolve
it in the same tool-call turn as the run's last piece of real work, so the list
is already clean when that turn returns and the only thing left to do is speak.
Never leave marking it as a call of its own after the work ends: a run whose
last scheduled action is a bookkeeping tool call ends on that call — the mark
lands every time, and the message meant to follow it never arrives. A compaction
boundary is a checkpoint, not an ending — a recap prompt, a background-task
notification, or a session-continuation preamble each mean the run is still owed
its turn, so answer in text alone, say where the run stands, and restore the
todo item if it did not survive. Each side of a boundary records its own
standing, because a run split across two transcripts is two runs to the record.
Every message from the user opens a task in the same transcript, and only a
reply carrying text and no tool call closes it, so answer a mid-run question,
correction, or recap in text before returning to tool calls. A reply to another
session is not that turn either: sending a message is a tool call, so send the
reply, let it return, then close in text alone.

## Step marker

Open every step with its marker on the first line of the message that enters it:
the word `STEP` in capitals, the number written in the step heading being
entered, a slash, and how many steps this workflow declares — `STEP <n>/<N>`.
Take the number from the heading, not from a count of finished steps. Write it
once on entry; re-entering a step after a correction writes it again. Keep
naming the step in prose as well.
