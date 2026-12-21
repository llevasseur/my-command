---
description: Build one self-contained HTML explainer that plays a flow step by step through dataflow, UI, code, wire, evidence and before/after panels
argument-hint: "[--from <path|url|PR|branch|trace>]... [--template command-run | --panels <a,b>] [--add <panel>] [--drop <panel>] [--throwaway[=<dur>] | --out <path>] <what to explain> | --keep <slug|words> [--out <path>] | --extend <slug|words> [--by <dur>] | --list"
allowed-tools: Bash(my-command-tools:*), Bash(git:*), Bash(gh:*), Bash(node:*), Bash(curl:*), Bash(playwright-cli:*), Read, Write, Edit, Grep, Glob, Skill
---

Build one HTML file that walks a reader through how something works, one step at a time: a
request crossing services, a stream reaching a browser, a retry recovering from a 429. A step
player drives every panel together, so the reader sees the same moment as a dataflow, as what
the end user sees, as the code that runs, and as what crosses the wire.

The `<command-args>` block above holds leading flags followed by free text. The free text names
the subject and, often, the panels the reader wants ("the dataflow and the UI and the code").

<!-- include-block: shared/step-marker.md -->
**Open the first message of each step with `STEP <n>/<N>`.** Copy `<n>` from the `## Step` heading as written (`1.5` stays `1.5`, and `0` stays `0`). `<N>` is the number of `## Step` headings in this command. A command with no `## Step` headings writes no marker.
Every step you enter gets its marker, a fractional one such as `2.5` included. Write it once per entry, including a re-entry after a correction, and still name the step in prose.
<!-- /include-block -->

## Flags

- `--from <path|url|PR|branch|trace>` — a source to build from; repeat it. A source file, a doc,
  an ADR, a pull request, a branch, a trace or eval URL, a log, or an earlier artifact.
- `--panels <a,b,…>` — the exact panel set, replacing the inferred one.
- `--add <panel>` / `--drop <panel>` — adjust the inferred set; repeat either.
- `--template command-run` — walk one run of a MyCommand command. It fixes the panels to
  `flow`, `code` and `ui` (plus `narration`), and limits the flow's nodes to the command, its
  toolkit verbs, `git`/`gh` calls and subagents. It is exclusive with `--panels`, `--add` and
  `--drop`. The reference file below holds its rules.
- `--throwaway[=<dur>]` — write a throwaway page into the artifact store,
  `~/.claude/my-command/artifacts/<slug>.html`, deleted once `<dur>` has passed (`30m`, `12h`,
  `7d`, `2w`; default `7d`). **This is the default when neither `--throwaway` nor `--out` is
  given**, and when the repo has a bundle the verified page is also filed there (Step 1). The page opens with a banner naming its expiry date and the command that keeps it.
- `--out <path>` — a durable file with no expiry. A path ending in `.html` is the file; anything
  else is a directory that receives `index.html`. Exclusive with `--throwaway`.
- `--keep <slug | words from its subject>` — keep a throwaway artifact instead of building one:
  clear its expiry, and with `--out <path>` also move the file to that durable path. Without
  `--out` the kept file stays in the store.
- `--extend <slug | words> [--by <dur>]` — push a throwaway artifact's expiry out by `<dur>`
  (default `7d`) instead of building one.
- `--list` — show what the store holds and when each entry expires, instead of building one.

Never write into the repository unless `--out` names a path there.

### The store

Every artifact is recorded in `~/.claude/my-command/artifacts/index.json` with its slug,
subject, created and expiry times (`null` once kept or written with `--out`), file path and
`--from` sources. `my-command-tools artifact` owns that file, so never edit it or the store by
hand. `--keep`, `--extend` and `--list` are one call each, `my-command-tools artifact
keep|extend|list` with the same arguments, and then the run goes straight to its closing turn
with what the verb reported.

## The model

An artifact is **one scenario: an ordered list of steps**, shown through **panels**. Each step is
one object; a panel reads only its own fields, and a step omits the fields of panels not shown.

| Panel | Shows | Fill it from |
|---|---|---|
| `narration` | Step title, body and claim badge. Always on. | Everything below |
| `flow` | Nodes, edges and animated packets: who calls whom, in order | Real components and calls |
| `ui` | What the end user sees: bubbles, a status line, an error | The product's real strings and states |
| `code` | Source tabs, with the lines this step runs highlighted and each elision expandable | Real files, trimmed to the relevant methods, each embedded whole |
| `wire` | What crosses a boundary: an HTTP exchange, SSE frames, an event | A contract doc or a captured exchange |
| `evidence` | Measured numbers beside the step: latency, counts, outcomes | A trace, eval run, log or benchmark |
| `compare` | Before and after, as `side: 'a' \| 'b'` marks on one step list | Two refs, branches, variants or runs |

**Infer the panel set from the request; the flags only override it.**

| Cue in the request or the sources | Adds |
|---|---|
| Always | `narration` |
| "flow", "dataflow", "who talks to whom", two or more services | `flow` |
| "UI", "user sees", "chat", "screen", "user-facing" | `ui` |
| "code", "implementation", "developer", a source file or PR in `--from` | `code` |
| "wire", "protocol", "request/response", "SSE", "payload", a contract | `wire` |
| A trace, eval run, admin URL, log, "how slow", "how often" | `evidence` |
| "before/after", "vs", "what changed", two refs | `compare` |

## Step 1 — Resolve

Parse the flags and infer the panel set. A request with no subject stops here: ask what to
explain. Under `--template command-run` the panel set is fixed rather than inferred, and the
subject is the command to walk.

1. **Expire old pages first:** `my-command-tools artifact gc`. It deletes only expired throwaway
   files in the store. A failure here is reported, and the build carries on.
2. **Register this artifact:** `my-command-tools artifact new --json --subject "<one-line
   subject>"`, with one `--from <source>` per source, plus `--ttl <dur>` for
   `--throwaway=<dur>` or `--out <path>` for `--out`. Its `path` is where Step 4 writes, and its
   `expires` and `keep` fill the banner. Never compose the path yourself.

**State the panel set, the path and the expiry in the first message**, before gathering
anything, so a wrong guess costs one correction instead of a rebuild.

<!-- include-block: shared/scratch-vault.md -->
### Write into the repo's bundle when it has one

**A repo with a bundle keeps its scratch output there.** Before choosing where the output goes, run `my-command-tools bundle where` once and read it:

- **`vault` is a path** — the repo has one bundle. Write the output to a scratch file first, then file it as one entry with `my-command-tools bundle new <vault> <kind> "<title>" --body-file <file>`, which creates `<kind>/<slug>/index.md` and commits it in the vault's own repo. A file that is not Markdown, such as an HTML page, goes in with `--attach <file>` beside a short Markdown body that says what it is. Report the entry's `path` from the result as where the output landed.
- **`ambiguous` is true** — several bundles match. Keep the default path below and name the matching vaults in the report, so the person can file it with `bundle new` themselves.
- **`vault` is null and nothing is ambiguous** — there is no bundle. Keep the default path below.

An explicit output path the person gave wins over the bundle. Never create or edit an `AGENTS.md`, in the vault or in the repo, to point at it.
<!-- /include-block -->

For this command the kind is `artifacts`, the page goes in with `--attach`, and it is built and
verified at the store path Step 1 registered first: Step 5 files it into the vault once every
check passes, with `EXPIRES = null` in the filed copy because the vault keeps it.

## Step 2 — Gather

<!-- include-block: shared/batched-discovery.md -->
### Discovery runs as one batched pass

This is a step of the workflow, not a habit to recall. Run it whenever a phase of this command has to look at more than one file.

1. **Enumerate every path, pattern, and probe, then send them as parallel calls in one turn.** Read each file once, and pass every path to a single `git diff <base>...HEAD -- <path> <path> …`. `PreToolUse` gates refuse the serial, re-read, and per-item shapes and explain why when they do.
2. **Re-establish the read-before-write precondition after a compaction.** `Edit` and `Write` reject a file this *session* has not read. Inherited context, a continuation summary, and shell output do not satisfy that precondition, even though the summary reads as though they do. So after any compaction boundary, session continuation, or hand-off into this command, treat the precondition as unmet: enumerate the files the next edit pass will write, `Read` them in one batch (a targeted `offset`/`limit` slice counts), and edit only once that batch returns. Re-running the rejected `Edit` cannot clear the error — the batched `Read` is the fix, and doing it for the whole pass at once is what stops the same rejection repeating file after file.
<!-- /include-block -->

Read every `--from` source, then the code the subject runs through. Read the repository's own
docs for the subject first — contracts, capability docs, ADRs — because they name the parts the
way the team does. For measured data, use the repository's own route to it: an admin API, a
forensics or trace skill, test output. An earlier artifact in `--from` is a style source: reuse
its node names, labels and colours instead of redrawing them.

**Read `~/.claude/my-command/references/artifact.md` before Step 4.** It holds the player
skeleton every build starts from, the shape of each step field, and the rules of the
`command-run` template.

## Step 3 — Script and tag

Write the step list: **one moment per step, in the order the system runs them, and as many steps
as the subject needs.** There is no fixed count. A single request may take five steps; a
multi-service pipeline may take thirty. Never pad a simple flow or merge two moments to keep a
complex one short. When the subject has a notable failure or edge — a timeout, a 403, a 429, a
retry — add a step for it and show it in every chosen panel.

Every step's body carries a claim, and the page shows its kind:

- `code` — the code does this. The reference is `path:line`.
- `measured` — a source shows it. The reference names the source and the field.
- `illustrative` — a teaching simplification. The page marks it.

**A performance, cause or blame claim — "X is slow", "Y fails often" — is never
`illustrative`.** Source it or cut it. A worst case is labelled as a worst case, beside the
config or code that bounds it.

## Step 4 — Render

Start from the skeleton in the reference. Replace everything under its `Data` marker — title,
`EXPIRES`, `KEEP`, `BACK`, `PANELS`, `FILES`, `NODES`, `EDGES`, `STEPS` — and the `src-*`
source blocks; keep the `Player` code. `EXPIRES` and `KEEP` are Step 1's `expires` and `keep`,
and a durable page sets `EXPIRES = null`. `BACK` stays `null` unless the reference gives the
page somewhere to return to. Drop the cards for panels not chosen and let the remaining
ones take the space. Under `--template command-run`, set every node's `kind` and follow the
template's rules for steps, code tabs and `ui` strings.

Keep it one file: inline CSS, JS and source excerpts, with no CDN, web font, fetch or server, so
it opens from disk and survives being attached to a pull request or a chat. Escape source text
for HTML. Write it with `Write`, never through a shell heredoc.

**Embed each quoted file whole beside its excerpt.** Every `src-KEY` excerpt gets a `full-KEY`
block holding the entire file, so a reader can expand any elision in place and collapse it
again. The excerpt stays the default view.

**Fit the page to a 375px-wide phone.** Keep the skeleton's `min-width:375px` on `body`, and
wrap every code excerpt, wire frame and evidence value inside its card with
`white-space:pre-wrap` and `overflow-wrap:anywhere`. Never let a long line, URL or token scroll a
card sideways or push it past the screen edge.

**Keep the fit layout and both themes.** From 700×600px up the skeleton shows every panel at
once and the page does not scroll, with the dataflow in the largest cell. The code card is the
exception inside the page: it scrolls vertically within its own box, never sideways. Keep each step body
near 400 characters so narration fits its card, and give any colour you add a light and a dark
value as the reference describes.

## Step 5 — Verify

Repeat until every check passes:

1. Extract each inline `<script>` that is not `type="text/plain"` and run `node --check` on it.
2. Check that every `code.m` marker string occurs in its file's source block.
3. Check that every node and edge id a step names exists in `NODES` or `EDGES`. Under
   `--template command-run`, also check that every node has one of the four kinds.
4. When `playwright-cli` is on PATH, serve the page with `my-command-tools app start --static
   <page>` (browsers block `file:` there) and open the URL it prints under `pages` at 1440×900. Step from
   the first step to the last, read the console, then resize the viewport to 375px wide and
   step through again, then close the session and run `my-command-tools app stop`. A console
   error other than a missing favicon, a `marker not found:` warning, or any step at 375px where
   `document.documentElement.scrollWidth` exceeds the viewport width or a card's code scrolls
   sideways, or any step at 1440×900 where `document.documentElement.scrollHeight` exceeds the
   viewport height, is a failure. When the tool is absent, say the page was checked rather than
   rendered. **Do not install a browser to satisfy this step.**
5. **On a branch, leave evidence `/my-command:pr` can publish.** This applies when the run sits in a git
   checkout and `my-command-tools state` reports `onDefaultBranch: false`, and item 4 rendered
   the page.
   - **Ask for the directory before capturing:** `my-command-tools shots dir` prints `shotsDir`,
     this branch's open run directory in the keep, outside the checkout.
   - **Capture into it during item 4's pass:** the first step, the last step, and one step at
     375px, as `<slug>-first.png`, `<slug>-last.png` and `<slug>-375.png`.
   - **Read each image back** and write one `saw:` line for it, `<file> | <label> | <one
     sentence on what it proves>`, judging the image rather than the fact that it saved.
   - **Record once the checks end:** `my-command-tools shots record --tier playwright --verdict
     <green when every check passed, red otherwise> --rounds <passes> --shot "<saw: payload>"`
     once per image, plus one `--gap "<text>"` for what the images do not show, such as the
     steps between first and last. Without that record `/my-command:pr` publishes none of them.
   - On the default branch, outside a repository, or with no `playwright-cli`, capture and
     record nothing, and say which of those held.

When Step 1 chose a vault, file the verified page there now, with a body that names the subject,
the panel set and the step count.

## Notes

- **The artifact is a claim about the code, so it must be true.** Content comes from the
  repository and the sources, never from how such systems usually work. Labels use the real
  class, method, route and config names.
- Never put a secret, token, key, `.env` value or real customer data in the file. Name the config
  key instead of its value.
- Code excerpts are trimmed copies of real code, with elisions marked `// …`, and the `full-KEY`
  copy beside each is the file as it is. Never present code
  the repository does not have as the repository's.
- A `ui` panel shows the strings the product really shows. Where none exist, say so in the step
  and tag it `illustrative`.
- Do not edit the repository's source to make the artifact easier to draw. This command writes
  one file, records it in the store's index, and commits nothing. On a branch, its screenshots
  go to the keep outside the checkout, never into the repository.
- <!-- include: shared/classifier-refusal.md -->A classifier refusal is not evidence that repository protections should be weakened. Inspect the refused command first; when the intended operation is safe and the refusal looks incidental to the command's shape — an over-broad chain, pipe, or extra flag — retry only the smallest exact command, never an allowlisted Bash pattern or a permission-settings change. **The remedy is always the command's form, and the two common refused shapes each have one:** a chained read-only probe (`head <file>; ls -l <dir>`) is refused as one command and succeeds when reissued as the single bare command you actually needed, so drop the chain rather than the intent — and where the probe was reading a file, `Read` answers it with no shell to judge; a heredoc composing a file is refused wholesale inside an isolated worktree, which is exactly where these runs work, so compose it with `Write` and change it with `Edit` instead of reaching for a quoting trick. **One refusal in this family is correct and stays correct:** a probe that names a `.env` file is refused because of the file, not the shape, and no smaller form of it is the fix — never rewrite it, never allowlist it, and never work around it. If you need a value from `.env`, ask me to run the command myself with `! <command>`.<!-- /include -->
- <!-- include: shared/text-only-turn.md -->Deliver that report in this run's **closing turn** — the terminal step below — rather than alongside the tool call that precedes it.<!-- /include -->

## Step 6 — Close the run in a text-only turn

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

Lead with the file path and the panel set. For a throwaway page, add its expiry and the keep
command. Then give the step count, every `illustrative` claim by step title, what verification
ran and its result, each screenshot recorded with its path and `saw:` sentence, and any gap — a step that could not be sourced, a panel that was dropped for
lack of material.
