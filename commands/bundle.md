---
description: Turn a repo's gitignored scratch folder (such as ./tmp) into an Obsidian vault that agents read and write through my-command-tools bundle — plan by default, write with --apply
argument-hint: "[<path>] [--target obsidian|app] [--layout <preset|file>] [--no-git] [--apply]"
allowed-tools: Bash(my-command-tools:*), Read, Glob, Grep, TodoWrite, AskUserQuestion
---

Turn a gitignored scratch folder into a **vault with two human UIs and an agent-facing CLI**. Obsidian, or the browser UI `my-command-tools bundle serve` runs, is for people. `my-command-tools bundle` is the agent API. All three read the same files, so the folder works with none of them running.

The folder stays what it was: local scratch, not a source of truth unless a person cites a path in it. This command changes where agents **write**, never when they read.

**The run plans by default and writes only with `--apply`.** The verb does every file and git operation and answers in JSON. This command makes the judgment calls: whether the plan is right, and which folder belongs under which kind.

<!-- include: shared/closing-turn-anchor.md -->**Before the first tool call, anchor the way this run ends.** Put "close the run in a text-only turn" in the harness todo/task list as its own final item — worded on its own, never folded into the work it follows. The todo list is live session state that a compaction carries forward; this prompt is not, so once this run is summarized that item is the only surviving record that an outcome is still owed. **A run another command invoked inline with the `Skill` tool anchors its handback instead**, worded as "hand back to the invoking command in its next turn": a nested run that spends a text-only turn ends the whole assistant turn and strands every step its parent still owes, so the item it carries must not tell it to. A run the user invoked directly, and one dispatched as a subagent, both anchor the text-only close. **Resolve the item in the same tool-call turn as the run's last piece of real work** — the teardown, the final `verify`, the closing `gh` call — so the anchor is already marked completed when that turn returns and the only thing left for the run to do is speak. **Never leave marking it as a call of its own after the work ends.** A run whose last scheduled action is a bookkeeping tool call ends on that call: the mark lands, the message that was meant to follow it does not, and the run records no outcome — the exact failure this anchor exists to prevent, arriving through the anchor itself. Compose the closing message against a task list that is already clean, and if the anchor somehow survives the work, close it alongside whatever you are already calling rather than scheduling a turn for it — a still-open anchor is never a reason to end the run on a tool call.<!-- /include -->

<!-- include-block: shared/step-marker.md -->
### Mark each step as you enter it

**Open every step with its marker, on the first line of the message that enters it:** the word `STEP` in capitals, the number written in the `## Step …` heading you are entering, a slash, and how many `## Step …` headings this command declares — `STEP <n>/<N>`. The marker states the step outright, so the record of this run anchors it exactly instead of inferring it from the words around it.

- **Take `<n>` from the heading, not from a count of the steps you have finished.** `## Step 1.5 — …` writes `1.5` and keeps the fraction. A command whose headings start at `## Step 0 — …` writes `0` for its first step. `<N>` is the number of `## Step …` headings in this command, counting a `Step 0` and a `Step 1.5` like any other.
- **A command with no `## Step …` headings has no marker to write.** A single `## Steps` list declares nothing to anchor against, so open those runs in prose alone.
- **Write the marker on entry, once.** Continuing inside a step you already opened writes nothing. Re-entering a step after a correction writes it again, because that is an entry.
- **Keep naming the step in prose as well.** The prose is the only reading for any message the marker is missing from (ADR 0024). Dropping it to save a line costs the fallback and buys nothing.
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
**Every run states its outcome on the way out, and *how* it states it depends on how this run was invoked.** One mechanic decides all three cases: in Claude Code an assistant message carrying text and **zero tool calls** ends the assistant's turn and hands control back to the user. That is what records a run's outcome — and it is also what strands a parent pipeline when a nested run spends one, because the parent's remaining steps never get a turn to run in.

**Tell which of the three cases this run is in before composing anything, from how it was invoked:**

- **Outermost** — the user invoked this command directly, as the prompt this turn is answering. No other command run encloses it. It **closes in a text-only turn**.
- **Nested inline** — another command invoked this one with the `Skill` tool in this same session, as a step of its own pipeline, and that parent still has steps owed once this one returns. It **hands back without spending a text-only turn**.
- **Subagent** — this run was dispatched with the `Agent` tool (`--sub`, a delegated unit, any Agent-tool dispatch). It has its own conversation, and its final message is a report *to* the parent session rather than a turn *in* the parent's conversation, so nothing of the parent's is waiting behind it. It **closes in a text-only turn**, exactly like an outermost run.

**Outermost and subagent: close in a text-only turn. Never skipped, never delegated.** The run is over when this session sends **one message carrying text and zero tool calls** — not when the work lands. That is the mechanic, not a style preference: a run's outcome is recorded only from a message with no tool call in it, so a message carrying the report *and* a tool call is recorded as a decision mid-run, and a run whose last message is a tool call records no outcome at all. Make the last tool call, let it return, then reply with text alone.

**Nested inline: hand back without spending a text-only turn.** Emit the report and the return marker as **text in the same assistant message that carries the parent's next tool call**, so the turn continues into the parent's next step instead of ending and returning control to the user. A nested run that closes in a text-only turn strands every step its parent still owes, including the next child, the teardown, and the parent's own outcome, so a live run reads as abandoned (ADR 0022). So do not compose a message of text alone here, and do not stop to let the parent speak: say what this run did, write the marker, and make the parent's next call in that same message. The parent's own closing turn is the one that records the outcome for both.

- **Every exit routes here, not just the shipped one.** Finished; nothing to do; a gate still failing; a step blocked, refused, or awaiting my answer; the request abandoned as wrong. The wording changes; which of the three cases applies does not. A run that stopped early says where it stopped and what is on the branch, and leaves `/my-command:revive <thread id>` as the recovery path when the proxy thread id is available. A nested run that stopped early still hands back in the parent's turn — it reports the stop as text beside the parent's next call, and the parent decides whether to carry on.
- **Say it in one self-contained line first**, then any detail. Someone who never saw the request should be able to read that line alone.
- **End the message with this run's return marker, alone on the last line, in all three cases:** the word `RETURN` in capitals, a space, then the name this run was invoked under, leading slash and all — `RETURN /<command>`, carrying whatever namespace prefix that invocation carried. Written **exactly once**, on the last line of the message that hands control back, whether that message is a text-only close or a nested handback riding the parent's next tool call. The marker is the only record of where a run handed control back, so it is never weakened, deferred to a later message, or dropped because the turn continues: without it a nested run's span runs on to the next nested invocation, or to the end of the transcript for the last one, and that run is charged with everything its host did after it returned. **A run that ends abnormally never reaches this step and writes no marker**, so its span still runs to the end of the transcript: the marker makes the normal exit exact and leaves the abnormal one exactly as it already was.
- **A compaction boundary is a checkpoint, not an ending.** A recap prompt ("The user stepped away and is coming back…"), a `[SYSTEM NOTIFICATION - NOT USER INPUT]` event, or a session-continuation preamble each mean the run is still owed its turn: answer that prompt in text alone, say where the run actually stands, and restore the anchor todo item if it did not survive. A session is likeliest to die just after a compaction, so that answer is often the only outcome the run ever records. **Each side of the boundary records its own standing**, because a run split across two transcripts is two runs to the record: one that carried a PR across a boundary and closed on neither side reads as two abandoned runs, not one shipped one.
- **Every prompt from me opens a task, and only a text-only reply closes it.** The transcript starts a new `## Task:` at each of my messages — a mid-run question, a correction, a recap prompt, a change of direction — and writes `- done:` only when a reply carries text and no tool call. So answer my message in text alone *before* returning to tool calls. That is true even inside a nested run: my message is addressed to the session, not to whichever command currently holds it. A run that reads the message and keeps working straight through leaves that task, and every task before it, with no outcome line. There is no `- done:` marker to type: that line is written for you from any text-only turn, and skipped entirely from a turn that carries a tool call.
- **A reply to another session is not this turn either.** `SendMessage` is a tool call, so a run whose whole job was answering another agent records no outcome when that reply is the last thing it sends. Send the reply, let it return, then close in text alone — even when the closing message says much what the reply already said.
- **A subagent's report is never the dispatching run's turn.** The outcome belongs to the session the run started in, so after an `Agent` call returns, close that run in a message of your own.
- **Resolve the anchor before the message is composed, never as a call after it.** Mark the anchor todo item completed in the same tool-call turn as the run's last piece of real work, so nothing is left scheduled when that turn returns and the run's next action is the message itself. A standalone final mark lands and the message never follows, so the run records no outcome (ADR 0022). Handing back with it still open reads as abandoned, so close it — alongside a call you were already making, never as a turn of its own.
- **Do not tack the report onto the tool call before it — in the two closing cases.** `ExitWorktree`, `worktree end`, `verify`, and a closing `gh` call are exactly the calls that sit at the end of an outermost or subagent run and swallow the outcome. The nested handback is the deliberate exception and the only one: there the report rides the parent's **next** call, which is what keeps the parent's turn alive.
<!-- /include-block -->

Lead with whether anything was written. A plan-only run says so and names the `--apply` invocation. An applied run names the vault path and the nested repo's commit.
