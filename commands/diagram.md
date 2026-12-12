---
description: Draw the architecture a change produces as a Mermaid diagram and attach it to that change's PR
argument-hint: "[-t <pr|branch>] [-k <kind>] [-c] [-o <path>] [-n] [what to focus on]"
allowed-tools: Bash(git:*), Bash(gh:*), Bash(my-command-tools:*), Bash(mmdc:*), Read, Edit, Write, Grep, Glob, Skill
---

Draw the architecture that a change produces, as one Mermaid diagram, and put it where the
change is being reviewed. The subject is a **change**, not a repository: the diagram exists so
a reviewer can see the shape of the thing before reading the diff, so it renders the system
**after** the change and marks what the change added or moved.

The `<command-args>` block above holds leading flags followed by free text. The free text, when
present, is a focus hint — the layer, boundary, or flow the diagram should be about.

<!-- include-block: shared/step-marker.md -->
**Open the first message of each step with `STEP <n>/<N>`.** Copy `<n>` from the `## Step` heading as written (`1.5` stays `1.5`, and `0` stays `0`). `<N>` is the number of `## Step` headings in this command. A command with no `## Step` headings writes no marker.
Every step you enter gets its marker, a fractional one such as `2.5` included. Write it once per entry, including a re-entry after a correction, and still name the step in prose.
<!-- /include-block -->

## Flags

- `--target` / `-t <PR-number-or-branch>` — diagram that PR (or that branch's PR) instead of the
  current branch's. A bare number is a PR number; anything else is a branch name.
- `--kind` / `-k <flowchart|sequence|class|er|state>` — force the diagram type. Default is
  chosen from the change itself (Step 3).
- `--comment` / `-c` — post the diagram as a new PR comment instead of updating the block in the
  PR body. Use when the body is owned by a template you should not touch.
- `--out` / `-o <path>` — write the diagram into the Markdown file at `<path>` instead of
  posting it to GitHub. Creates the file when it does not exist; otherwise replaces the block
  between the markers and leaves the rest alone.
- `--dry-run` / `-n` — render the diagram in the reply and change nothing: no PR edit, no
  comment, no file write.
- Anything not a recognized flag is the focus hint.

## Where the diagram goes

The block is always the same fenced Mermaid diagram wrapped in markers, so a re-run replaces
what the last run wrote instead of stacking a second copy:

````markdown
## Architecture

<!-- diagram:start -->
```mermaid
…
```
<!-- diagram:end -->
````

Resolve the destination in this order, and say which one you used:

1. `--out <path>` given → the file. Nothing is posted to GitHub.
2. `--dry-run` given → the reply only.
3. An open PR exists for the subject → its body (or a new comment under `--comment`).
4. No PR exists yet → **hand the block back rather than creating one.** `/my-command:diagram` never opens
   a PR. Print the block, say it is unattached, and name the PR-opening step that should carry
   it — this is the case `--add` produces, and Step 6 covers it.

Editing a PR body means rewriting text a human may have written. **Only the marker block is
yours**: preserve every other byte of the body, and when the body has no markers yet, append
the block at the end rather than rearranging what is there.

## Step 0 — Load the diagramming skill first

Run this before Step 1, on every run, including `--dry-run`.

A skill installed on this device may already own the Mermaid syntax and the type-selection rules
this command otherwise applies by hand. Loading it costs one call, and it outranks the summaries
in Steps 3 and 4: a skill is maintained against Mermaid's own grammar, while those lists only
carry the failures seen so far.

1. **Look for one.** Check the skills available in this session for one covering Mermaid or
   software diagramming. `mermaid-diagrams` is the one that normally covers it, and it ships a
   `references/` directory with per-diagram-type syntax. Judge by what the listing actually
   offers, never by a name you expect to be there.
2. **Load the match with the `Skill` tool** before writing any Mermaid, and name the skill you
   loaded in the closing report.
3. **A miss is an expected answer**, not a failure. When no installed skill covers diagramming,
   say so once and apply Steps 3 and 4 as written. Never install a skill to satisfy this step.

Where a loaded skill and this file disagree about **syntax or diagram-type choice**, the skill
wins. Where they disagree about what the diagram is *for* — one claim about one change, marked
nodes, 5–20 real names, the marker block — this file wins, because those rules are about the
review rather than about Mermaid.

## Step 1 — Resolve the subject and its diff

One batch, not a sequence of probes:

- `my-command-tools state` — the branch, its base, its `commits`, and the per-file `diffStat`.
  Pass `--cwd <absolute path>` when the repo is not the session's cwd; never `cd` into it.
- `gh pr view <target> --json number,url,title,body,headRefName,baseRefName,state` — omit
  `<target>` for the current branch. **A missing PR is an expected answer here**, not a failure:
  end that probe with `|| true` and fall through to destination 4.
- `git diff --stat <base>...HEAD` for the file list when there is no PR to read it from.

The subject is the diff between the base and the head, plus the code that diff touches. A file
the change did not touch still belongs on the diagram when it is what the change plugs into —
the diagram is of the architecture, not of the diff.

Stop and say so, rather than guessing, when the subject resolves to an empty diff: there is no
architecture to draw for a change that made none.

## Step 2 — Read the change

<!-- include-block: shared/batched-discovery.md -->
### Discovery runs as one batched pass

This is a step of the workflow, not a habit to recall. Run it whenever a phase of this command has to look at more than one file.

1. **Enumerate every path, pattern, and probe, then send them as parallel calls in one turn.** Read each file once, and pass every path to a single `git diff <base>...HEAD -- <path> <path> …`. `PreToolUse` gates refuse the serial, re-read, and per-item shapes and explain why when they do.
2. **Re-establish the read-before-write precondition after a compaction.** `Edit` and `Write` reject a file this *session* has not read. Inherited context, a continuation summary, and shell output do not satisfy that precondition, even though the summary reads as though they do. So after any compaction boundary, session continuation, or hand-off into this command, treat the precondition as unmet: enumerate the files the next edit pass will write, `Read` them in one batch (a targeted `offset`/`limit` slice counts), and edit only once that batch returns. Re-running the rejected `Edit` cannot clear the error — the batched `Read` is the fix, and doing it for the whole pass at once is what stops the same rejection repeating file after file.
<!-- /include-block -->

Read for structure, not for review: which modules exist afterwards, what calls what, where a
request enters, where state is written, which boundary the change moved. Follow an import or a
route registration one hop past the diff when that hop is what the new code attaches to; do not
walk the whole graph.

## Step 3 — Decide what the diagram claims

A diagram that redraws the repository is worth nothing. Pick the one claim a reviewer needs and
draw that:

- **What changed shape.** A node the change added, a call that now goes somewhere else, a
  boundary that moved. Mark those nodes; leave the untouched context plain.
- **Direction.** Arrows follow data or control, one direction per edge, labelled when the label
  is not obvious from the two ends.
- **Scale.** Roughly 5–20 nodes. Over that, the diagram is a map nobody reads — collapse a layer
  into one node, or narrow to the focus hint.
- **Names are real.** A node is a module, route, table, service, or command that exists by that
  name — `server/src/api.ts`, `/api/sessions`, `suggestion-status.json`. Never `Component A`.
- **One diagram.** Not a set. If the change genuinely spans two unrelated flows, diagram the one
  the focus hint names, and say in the reply what you left out.

Pick the kind from the change unless `--kind` forced one:

- `flowchart` — the default, and right for a module/data-flow change.
- `sequence` — a request/response or multi-actor protocol change, where **order** is the point.
- `er` — a schema or persistence change.
- `class` — a type/interface hierarchy change.
- `state` — a lifecycle or status-machine change.

## Step 4 — Write Mermaid that renders

GitHub renders an invalid diagram as a red error block in the PR, so syntax is not a detail.
Write to the skill Step 0 loaded where there was one; the list below is what this command knows
on its own, and it is the whole of the rule only when Step 0 found nothing. The forms that break
most often:

- **Quote any label holding `(`, `)`, `[`, `]`, `{`, `}`, `:`, `,`, `#`, or `"`** —
  `A["parse(args)"]`, never `A[parse(args)]`.
- **`end` is reserved.** Never use it as a node id; `subgraph` blocks close with it.
- **Node ids are bare identifiers** — no slashes, dots, or spaces. Put the path in the label:
  `api["server/src/api.ts"]`.
- **Edge labels** are `A -->|writes| B` or `A -- writes --> B`, not both forms mixed.
- **`subgraph` needs a quoted title** when the title has spaces: `subgraph "HTTP layer"`.
- **No HTML** beyond `<br/>` for a line break.
- **Direction is declared once**: `flowchart LR` (or `TD`). `LR` reads better in a PR's width.
- A `sequenceDiagram` uses `participant`/`->>`, and none of the flowchart forms above.

Mark what the change touched with a class rather than colour words in the label:

```mermaid
flowchart LR
  classDef added stroke-width:2px,stroke-dasharray:0,stroke:#2da44e
  …
  class newNode added
```

Validate before attaching. `mmdc --input <file> --output <file>.svg` when `mmdc` is on PATH
(`command -v mmdc` — a miss is an expected answer, not a failure). When it is not installed,
**do not install it**: re-read the diagram against the list above instead, and say in the reply
that it was checked by inspection rather than rendered.

## Step 5 — Attach it

Per the destination resolved above.

- **PR body.** Read the current body from Step 1's `gh pr view` output, replace the text between
  the markers (or append the whole block when they are absent), and write it back with
  `gh pr edit <number> --body-file <path>` — compose the file with the `Write` tool, never a
  heredoc. <!-- include: shared/gh-identity.md -->This device is logged in as more than one GitHub account, and `gh`'s GraphQL-backed writes (`gh pr create`, `gh pr edit`) authenticate as whichever one is active — so on a repo owned by another of them GitHub answers `must be a collaborator`. That is the wrong identity, not a permission to request, and the right account is not a guess: it is the remote's owner. `my-command-tools pr` resolves it internally and reports the `identity` that worked, so nothing extra is needed there. For any other `gh` write, ask the toolkit — `my-command-tools identity` names the `owner`, the `active` account, and the one plain `select` command, and `my-command-tools identity --select` runs it. **Never compose `GH_TOKEN="$(gh auth token --user <login>)" <command>`**: an assignment wrapping a command substitution is refused on shape, and it guesses at a login the remote already states.<!-- /include -->
- **Comment** (`--comment`). `gh pr comment <number> --body-file <path>`. A comment cannot be
  replaced in place, so on a re-run edit your own previous diagram comment
  (`gh pr comment --edit-last`) rather than adding another.
- **File** (`--out`). `Read` the target first when it exists, then `Edit` between the markers.
  A new file gets the heading plus the block and nothing else.
- **Dry run** (`--dry-run`). Nothing is written.

Never touch code, tests, or any file other than the `--out` target. `/my-command:diagram` does not commit
and does not push; a run inside `/my-command:task` leaves that to `/my-command:task`.

## Step 6 — Composing into `/my-command:task` with `--add`

`/my-command:task -a diagram <prompt>` weaves this command into a task run, and there are only two
positions worth using:

- **After `/my-command:pr`** — the normal one. The PR exists, so the diagram lands in its body in one pass:
  `/my-command:task -a diagram once the PR is open, diagram the new ingest path <criteria>`.
- **Before `/my-command:pr`** — the pre-PR case. There is no PR to attach to, so this run produces the
  block and hands it back for `/my-command:pr` to include in the description it writes. Say plainly that
  the block is unattached and must be carried into the PR body; if `/my-command:pr` opens the PR without
  it, run `/my-command:diagram` again afterwards, which attaches it to the now-existing PR.

Either way `/my-command:diagram` opens nothing, commits nothing, and never blocks the task: a subject that
cannot be resolved or a diagram that cannot be attached is reported, and the task run continues.

## Notes

- **The diagram is a claim about the code, so it must be true.** Every node comes from something
  read in Step 2. A plausible-looking box for a service the repo does not have is worse than no
  diagram, because a reviewer will believe it.
- Re-running is safe and expected — the markers make it a replacement, never an append.
- A subject with no architectural content (a copy change, a version bump, a comment cleanup) is
  a legitimate "nothing to draw". Say that instead of drawing a diagram of two boxes.
- <!-- include: shared/classifier-refusal.md -->A classifier refusal is not evidence that repository protections should be weakened. Inspect the refused command first; when the intended operation is safe and the refusal looks incidental to the command's shape — an over-broad chain, pipe, or extra flag — retry only the smallest exact command, never an allowlisted Bash pattern or a permission-settings change. **The remedy is always the command's form, and the two common refused shapes each have one:** a chained read-only probe (`head <file>; ls -l <dir>`) is refused as one command and succeeds when reissued as the single bare command you actually needed, so drop the chain rather than the intent — and where the probe was reading a file, `Read` answers it with no shell to judge; a heredoc composing a file is refused wholesale inside an isolated worktree, which is exactly where these runs work, so compose it with `Write` and change it with `Edit` instead of reaching for a quoting trick. **One refusal in this family is correct and stays correct:** a probe that names a `.env` file is refused because of the file, not the shape, and no smaller form of it is the fix — never rewrite it, never allowlist it, and never work around it. If you need a value from `.env`, ask me to run the command myself with `! <command>`.<!-- /include -->
- <!-- include: shared/text-only-turn.md -->Deliver that report in this run's **closing turn** — the terminal step below — rather than alongside the tool call that precedes it.<!-- /include -->

## Step 7 — Close the run in a text-only turn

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

Lead with what the diagram claims and where it landed — PR number and URL, the file path, or
"unattached, handed to `/my-command:pr`" — or with why there was nothing to draw. Name the skill Step 0
loaded, or say that no installed skill covered diagramming.
