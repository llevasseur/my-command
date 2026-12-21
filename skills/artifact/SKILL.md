---
name: artifact
description: Build one self-contained HTML explainer that plays a flow step by step through dataflow, UI, code, wire, evidence and before/after panels.
---

# Artifact

Build one HTML file that walks a reader through how something works, one step at a time: a
request crossing services, a stream reaching a browser, a retry recovering from a 429. A step
player drives every panel together, so the reader sees the same moment as a dataflow, as what
the end user sees, as the code that runs, and as what crosses the wire.

Arguments are leading flags followed by free text. The free text names the subject and, often,
the panels the reader wants.

## Flags

- `--from <path|url|PR|branch|trace>` — a source to build from; repeat it. A source file, a doc,
  an ADR, a pull request, a branch, a trace or eval URL, a log, or an earlier artifact.
- `--panels <a,b,…>` — the exact panel set, replacing the inferred one.
- `--add <panel>` / `--drop <panel>` — adjust the inferred set; repeat either.
- `--template command-run` — walk one run of a MyCommand command. It fixes the panels to
  `flow`, `code` and `ui` (plus `narration`), and limits the flow's nodes to the command, its
  toolkit verbs, `git`/`gh` calls and subagents. It is exclusive with `--panels`, `--add` and
  `--drop`. `references/player.md` holds its rules.
- `--throwaway[=<dur>]` — write a throwaway page into the artifact store,
  `~/.claude/my-command/artifacts/<slug>.html`, deleted once `<dur>` has passed (`30m`, `12h`,
  `7d`, `2w`; default `7d`). **The default when neither `--throwaway` nor `--out` is given**, and the
  verified page is also filed in the repository's bundle when it has one (step 1). The
  page opens with a banner naming its expiry date and the command that keeps it.
- `--out <path>` — a durable file with no expiry. A path ending in `.html` is the file; anything
  else is a directory that receives `index.html`. Exclusive with `--throwaway`.
- `--keep <slug | words from its subject>` — keep a throwaway artifact instead of building one;
  with `--out <path>` the file also moves to that durable path, and without it stays in the store.
- `--extend <slug | words> [--by <dur>]` — push a throwaway artifact's expiry out (default `7d`).
- `--list` — show what the store holds and when each entry expires.

Never write into the repository unless `--out` names a path there. Every artifact is recorded in
the store's `index.json` (slug, subject, created, expires — `null` once kept or written with
`--out` — path, and the `--from` sources), and `my-command-tools artifact` owns that file: never
edit it or the store by hand. `--keep`, `--extend` and `--list` are one call each —
`my-command-tools artifact keep|extend|list` with the same arguments — and then the run closes
with what it reported.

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

**Infer the panel set from the request; the flags only override it.** Always `narration`.
"Flow", "dataflow" or two or more services add `flow`. "UI", "user sees", "chat" or "screen" add
`ui`. "Code", "implementation", "developer", or a source file or pull request in `--from` add
`code`. "Wire", "protocol", "SSE", "payload" or a contract add `wire`. A trace, eval run, admin
URL, log, "how slow" or "how often" add `evidence`. "Before/after", "vs", "what changed" or two
refs add `compare`.

## Steps

1. **Resolve.** Parse the flags and infer the panel set; with no subject, ask what to explain.
   Under `--template command-run` the panel set is fixed and the subject is the command to walk.
   Run `my-command-tools artifact gc` to expire old pages (report a failure and carry on), then
   `my-command-tools artifact new --json --subject "<one-line subject>"` with one
   `--from <source>` per source, plus `--ttl <dur>` for `--throwaway=<dur>` or `--out <path>`.
   Its `path` is where step 4 writes; its `expires` and `keep` fill the banner. State the panel
   set, the path and the expiry in the first message, before gathering anything, so a wrong guess
   costs one correction instead of a rebuild.
   Without `--out`, also run `my-command-tools bundle where` once: when it reports one `vault`,
   the verified page is filed there as an `artifacts` entry (step 5), with `EXPIRES = null` in the
   filed copy; when it reports `ambiguous`, name the matching vaults in the report. Never create
   or edit an `AGENTS.md` to point at the vault.
2. **Gather, as one batched pass.** Enumerate every path first, issue those reads together
   instead of one per turn, and read each file once. Read every `--from` source, then the code
   the subject runs through. Read the repository's own docs for the subject first — contracts,
   capability docs, ADRs. For measured data, use the repository's own route to it: an admin API,
   a forensics or trace skill, test output. An earlier artifact in `--from` is a style source:
   reuse its node names, labels and colours. **Read `references/player.md` in this skill's
   directory before step 4**; it holds the player skeleton, the shape of each step field, and the rules
   of the `command-run` template.
3. **Script and tag.** Write one moment per step, in the order the system runs them, and as many
   steps as the subject needs. There is no fixed count: a single request may take five steps, a
   multi-service pipeline thirty. Never pad a simple flow or merge two moments to keep a complex
   one short. When the subject has a notable failure or edge — a timeout, a 403, a 429, a retry —
   add a step for it and show it in every chosen panel. Every step's body carries a claim: `code` (the
   code does this; reference `path:line`), `measured` (a source shows it; name the source and
   field) or `illustrative` (a teaching simplification the page marks). **A performance, cause or
   blame claim is never `illustrative`:** source it or cut it, and label a worst case as one,
   beside the config or code that bounds it.
4. **Render.** Start from the skeleton. Replace everything under its `Data` marker and the
   `src-*` source blocks; keep the `Player` code. Set `EXPIRES` and `KEEP` from step 1's
   `expires` and `keep`; a durable page sets `EXPIRES = null`. Leave `BACK` as `null` unless
   the reference gives the page somewhere to return to. Drop the cards for panels not
   chosen. Under `--template command-run`, give every node its `kind` and follow the template's
   rules for steps, code tabs and `ui` strings. Keep it one file — inline CSS, JS and source excerpts, no CDN, web font, fetch or
   server — and escape source text for HTML. Write it with the file-writing tool, never through
   a shell heredoc. **Embed each quoted file whole beside its excerpt:** every `src-KEY` excerpt
   gets a `full-KEY` block holding the entire file, so a reader can expand any elision in place
   and collapse it again; the excerpt stays the default view. **Fit the page to a 375px-wide phone:** keep the skeleton's
   `min-width:375px` on `body`, and wrap every code excerpt, wire frame and evidence value inside
   its card with `white-space:pre-wrap` and `overflow-wrap:anywhere`, so no long line, URL or
   token scrolls a card sideways or pushes it past the screen edge. **Keep the fit layout and
   both themes:** from 700×600px up the skeleton shows every panel at once without scrolling,
   except that the code card scrolls vertically within its own box, never sideways. Keep each step body near 400 characters, and give any colour you add a light and a dark
   value as the reference describes.
5. **Verify, until every check passes.** Run `node --check` on each inline `<script>` that is not
   `type="text/plain"`. Check every `code.m` marker occurs in its source block, and every node
   and edge id a step names exists; under `--template command-run`, also that every node has one
   of the four kinds. When `playwright-cli` is on PATH, serve the page with
   `my-command-tools app start --static <page>`, open the URL it prints under `pages` at 1440×900, step from
   first to last, read the console, resize the viewport to 375px wide and step through again,
   then close the session and run `my-command-tools app stop`;
   any console error but a missing favicon, a `marker not found:` warning, or any step at 375px
   where `document.documentElement.scrollWidth` exceeds the viewport width or a card's code
   scrolls sideways, or any step at 1440×900 where `document.documentElement.scrollHeight`
   exceeds the viewport height, fails. Without the tool, say the page was checked rather than
   rendered, and do not install a browser for it. **On a branch, leave evidence the
   pull-request workflow can publish:** when the run sits in a git checkout whose branch is not
   the default one and the page was rendered, ask `my-command-tools shots dir` for the directory
   before capturing, save the first step, the last step and one step at 375px into it as
   `<slug>-first.png`, `<slug>-last.png` and `<slug>-375.png`, read each image back into one
   line, `<file> | <label> | <one sentence on what it proves>`, and once the checks end run
   `my-command-tools shots record --tier playwright --verdict <green, or red if a check still
   fails> --rounds <passes>` with one `--shot` per line and one `--gap` for what the images do
   not show. Without that record nothing is published. On the default branch, outside a
   repository, or without the browser tool, capture and record nothing and say which held.
   When step 1 chose a vault, file the verified
   page there: write a short Markdown body naming the subject, the panel set and the step count,
   then run `my-command-tools bundle new <vault> artifacts "<title>" --body-file <body> --attach
   <page>`, which commits both in the vault's own repository. Report the entry's `path`.

## Rules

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
- Do not edit the repository's source to make the artifact easier to draw. This skill writes one
  file, records it in the store's index, and commits nothing. On a branch its screenshots go to
  the keep outside the checkout, never into the repository.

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
- Lead with the file path and the panel set (and, for a throwaway page, its
  expiry and the keep command), then the step count, every `illustrative`
  claim by step title, what verification ran and its result, and any gap.
- The last line, alone and written exactly once, is `RETURN` and the name this
  run was invoked under.
- User messages, and recap prompts or notices after a compaction, get a
  text-only reply before any more tool calls. A compaction boundary is a
  checkpoint, not an ending: say where the run stands, and restore the anchor
  if it was lost.
- After a message to another agent or a subagent's result returns, close in a
  message of your own. Their output is not this turn.
