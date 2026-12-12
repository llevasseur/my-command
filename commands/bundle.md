---
description: Turn a repo's gitignored scratch folder (such as ./tmp) into an Obsidian vault that agents read and write through my-command-tools bundle — plan by default, write with --apply
argument-hint: "[<path>] [--target obsidian|app] [--layout <preset|file>] [--no-git] [--apply]"
allowed-tools: Bash(my-command-tools:*), Read, Glob, Grep, TodoWrite, AskUserQuestion
---

Turn a gitignored scratch folder into a **vault with two human UIs and an agent-facing CLI**. Obsidian, or the browser UI `my-command-tools bundle serve` runs, is for people. `my-command-tools bundle` is the agent API. All three read the same files, so the folder works with none of them running.

The folder stays what it was: local scratch, not a source of truth unless a person cites a path in it. This command changes where agents **write**, never when they read.

**The run plans by default and writes only with `--apply`.** The verb does every file and git operation and answers in JSON. This command makes the judgment calls: whether the plan is right, and which folder belongs under which kind.

<!-- include-block: shared/step-marker.md -->
**Open the first message of each step with `STEP <n>/<N>`.** Copy `<n>` from the `## Step` heading as written (`1.5` stays `1.5`, and `0` stays `0`). `<N>` is the number of `## Step` headings in this command. A command with no `## Step` headings writes no marker.
Every step you enter gets its marker, a fractional one such as `2.5` included. Write it once per entry, including a re-entry after a correction, and still name the step in prose.
<!-- /include-block -->

## Flags

Parse leading flags and the optional path out of the `<command-args>` block.

- `<path>` — the folder to bundle. Default `./tmp`. The repo around it has to gitignore it.
- `--apply` — write the vault. Without it the run prints the plan and changes nothing.
- `--layout <preset|file>` — the kinds this vault files entries under. `default` is the only preset: `context`, `research`, `plans`, `artifacts`, `demos`, `prompts`, `setup`, `archive`. A file is a YAML with one line, `kinds: [a, b, c]`. A vault that already has a `layout.yaml` keeps it unless this flag is given.
- `--no-git` — skip the nested git repo. Agent writes then have no history and no undo, so say that in the report.
- `--target obsidian|app` — which UI the run hands over. Both write the same files, so a vault made for one opens in the other with nothing to migrate. `obsidian`, the default, ends by telling the person how to open the folder in Obsidian. `app` ends by starting the browser UI (Step 4).

## Step 1 — Plan, and check the folder is ignored

Run the plan. It writes nothing, whatever the flags:

```bash
my-command-tools bundle init <path> --dry-run [--layout <value>] [--no-git] [--target <value>]
```

Read the result before anything else:

- **`blocked` is not null** — the repo in `parent.repo` does not gitignore the folder. Stop here, before any write. Say which line would fix it (`<path>/` in that repo's `.gitignore`) and ask whether to add it. Do not edit the parent `.gitignore` without that answer, and do not continue until the plan comes back with `blocked: null`.
- **`parent.repo` is null** — the folder is in no git repo, so there is nothing for it to leak into. Carry on and say so.
- **The verb exits 2** — a usage error, such as an unknown `--target` or a layout it cannot read. Relay its `error` and stop.

## Step 2 — Present the plan

Show the plan as four short lists, in this order. Leave out a list that is empty, except the last.

1. **Files to create** — `create`, grouped: the ignore files, the `.obsidian/` config, `layout.yaml`, one folder and one template per kind, `_index.base`, `_gaps.md`, `README.md`, and `.git/` unless `--no-git`. Name `update` separately: those files exist and would be regenerated.
2. **Folders that fit no kind** — `unmapped`. For each, propose one kind from `layout.kinds` with a one-clause reason, or propose leaving it where it is. Read a folder's top-level listing first when its name does not settle it. A folder of code, a cloned repo, or a build workspace stays where it is: moving it breaks whatever runs from that path.
3. **Frontmatter to backfill** — `backfill`, as a count per kind plus the keys being added. The backfill adds `kind` from the folder, `title` from the first heading or the filename, `created` and `updated` from the file's age, and `status: active`. It keeps every key a file already has and never changes a body.
4. **Heavy ignored paths** — `heavy.paths` with sizes in MB or GB, then `oversized`, the files over 50 MB that are excluded on size alone. This is what the vault hides from every reader. Nothing is deleted.

If `unconverted` is not empty, say which `!` rules Obsidian cannot express. Those files stay visible in Obsidian only if nothing else hides them.

**Without `--apply`, the run ends here.** Say that nothing changed and give the invocation that applies this plan, then go to the closing step.

## Step 3 — Apply

Runs only with `--apply`.

1. **Settle the moves first.** For the folders in `unmapped`, ask once, with every proposed mapping in one question: move as proposed, move some, or move none. Nothing moves without that answer. An unmapped folder left in place is fine: it stays readable and `ls` still lists its files.
2. **Run it**, with one `--map <folder>=<kind>` per approved move:

   ```bash
   my-command-tools bundle init <path> [--layout <value>] [--no-git] [--map <folder>=<kind>]...
   ```

   A move puts `<folder>/` at `<kind>/<folder>/`. The verb refuses a move whose destination exists and makes no change when it refuses.
3. **Read the result.** `create` and `update` are what was written. `commits.baseline` is the state of the backfilled files before the backfill and `commits.init` is the vault itself, so either can be reverted in the nested repo. `registry.added` says whether this vault was newly recorded in the device-wide list of vaults.
4. **Confirm it is idempotent only if something looks off.** A second `init` reports empty `create` and `update` and a null `commits.init`. Do not run it as a matter of routine.

## Step 4 — Hand the vault over

Report, in this order:

1. **The vault path**, absolute, and what was written or moved.
2. **How to open it.**
   - `--target obsidian`: in Obsidian, "Open folder as vault" on that path. Bases and Templates are switched on, `_index.base` lists entries by kind, and `_templates/` holds one template per kind.
   - `--target app`: start the browser UI as a background Bash call that keeps running, `my-command-tools bundle serve <path> --open`, then read its first output line for the URL, which is `http://127.0.0.1:4317` unless that port was taken. Give that URL. It serves this vault and every other one the device registry records, read-only, and stops on Ctrl-C. Say how to start it again later: the same command, or `pnpm bundle:ui` inside the MyCommand repo.
3. **How agents use it.** `/my-command:use-bundle <request>` loads the vault's README, its `context/` entries and its pinned ones, plus what the request needs, then does the request. The vault's own `README.md` carries its agent conventions. Never write or offer to write a line into the repo's `AGENTS.md` or `CLAUDE.md`, and never create one inside the vault: a repo can hold several bundles, and every one of them is gitignored.
4. **What the vault does not cover**, in one or two lines: Obsidian's excluded files hide a path from search, the graph and link suggestions rather than from every view; the browser UI hides it everywhere but cannot edit; and edits made in Obsidian are not committed to the nested repo. Friction beyond that goes in the gap log.

## Notes

- **The folder has to be gitignored by the repo around it.** The verb enforces this on every write. A vault holds scratch and sits beside secrets, and the nested repo inside it is local history that belongs in no parent commit.
- **`.bundleignore` is the one hard-exclude list.** The nested `.gitignore` and Obsidian's excluded files are generated from it. After editing it, run `my-command-tools bundle sync-ignore <path>`. Never hand-edit the two generated files.
- **Never open, print or commit a `.env`**, a key file, or anything else `.bundleignore` matches, in the plan or anywhere else. Sizes and paths of ignored directories are fine. Contents are not.
- **Working in a vault afterwards uses the same verb:** `my-command-tools bundle new <path> <kind> "<title>" [--body-file <file>]` creates `<kind>/<slug>/index.md` from the kind's template and commits it; `bundle save <path> <entry>` commits an edit to one entry and stamps its `updated`; `bundle ls <path>` lists entries with their frontmatter, filtered by `--kind`, `--status`, `--tag`, `--pinned` or `--stale <days>`; `bundle search <path> "<words>"` searches their text; `bundle where` finds this repo's vaults; `bundle gap <path> "<text>"` appends a dated row to `_gaps.md`; `bundle gc <path>` reports the heaviest ignored paths and stale entries and deletes nothing.
- **A vault made before the `context` kind existed** gets it with `my-command-tools bundle init <path> --layout default`, which adds the folder and its template and keeps everything else.
- **Log a gap when the vault falls short** — a file type that does not render, an edit the browser UI cannot make, a question the git log could answer and nothing showed. A gap that keeps recurring is the evidence for the next change to the UI.
- **The nested repo has no remote, and none is added here.** Do not push it, and do not register it as a submodule of the parent.

## Step 5 — Close the run in a text-only turn

<!-- include-block: shared/closing-turn.md -->
**How a run ends depends on how it was invoked.** A message with text and zero tool calls ends the assistant's turn, and only such a message records an outcome.

- **Outermost** (the user typed this command) **and subagent** (dispatched with the `Agent` tool): close in a text-only turn. Make the last tool call, let it return, then reply with text alone.
- **Nested inline** (another command invoked this one with the `Skill` tool): this run hands back without spending a text-only turn. Write the report and the marker as text in the same message as the parent's next tool call. A text-only turn here would strand the parent's remaining steps.

In every case:

- **Anchor the ending before the first tool call.** Add "close the run in a text-only turn" (nested: "hand back to the invoking command in its next turn") to the todo list as its own last item. Mark it done in the same turn as the last real work, never in a tool call of its own.
- Every exit goes through this step: shipped, nothing to do, a gate failing, blocked, refused, or waiting for my answer. A run that stopped early says where it stopped and what is on the branch, and names `/my-command:revive <thread id>` when the thread id is known.
- The first line states the outcome on its own. Detail follows.
- The last line, alone and written exactly once, is `RETURN /<command>`: the name this run was invoked under, with any namespace prefix.
- My messages, and recap prompts or system notices after a compaction, get a text-only reply before any more tool calls. A compaction boundary is a checkpoint, not an ending: say where the run stands, and restore the anchor if it was lost.
- After a `SendMessage` or `Agent` call returns, close in a message of your own. Their output is not this turn.
<!-- /include-block -->

Lead with whether anything was written. A plan-only run says so and names the `--apply` invocation. An applied run names the vault path and the nested repo's commit.
