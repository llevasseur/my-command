---
type: feature
title: artifact
description: Build one self-contained HTML explainer that plays a flow step by step through dataflow, UI, code, wire, evidence and before/after panels.
tags: [command, docs, explainer, html]
timestamp: 2026-12-10
dirty: true
---

# artifact

## Summary

Builds one HTML file that walks a reader through how something works, one step at a time. A
step player (scrubber, play/pause, prev/next, arrow keys) drives every panel together, so the
same moment shows as a dataflow, as what the end user sees, as the code that runs, and as what
crosses the wire. It writes one file and commits nothing.

## Flags / Parameters

- `--from <path|url|PR|branch|trace>` — a source to build from; repeatable. Source files, docs,
  ADRs, pull requests, branches, trace or eval URLs, logs, or an earlier artifact to match.
- `--panels <a,b,…>` — the exact panel set, replacing the inferred one.
- `--add <panel>` / `--drop <panel>` — adjust the inferred set.
- `--template command-run` — walk one run of a MyCommand command, with the panels and node
  vocabulary fixed. Exclusive with `--panels`, `--add` and `--drop`.
- `--throwaway[=<dur>]` — the default. Writes `~/.claude/my-command/artifacts/<slug>.html`,
  deleted once `<dur>` has passed (`30m`, `12h`, `7d`, `2w`; default `7d`). When
  `my-command-tools bundle where` finds exactly one bundle, the verified page is also filed there
  as an `artifacts` entry with `bundle new --attach`, with no expiry.
- `--out <path>` — a durable `.html` file, or a directory that receives `index.html`, with no
  expiry. Exclusive with `--throwaway`.
- `--keep <slug | words> [--out <path>]` — keep a throwaway artifact; `--out` also moves it to a
  durable path.
- `--extend <slug | words> [--by <dur>]` — push a throwaway artifact's expiry out (default `7d`).
- `--list` — what the store holds and when each entry expires.
- Free text — the subject, and often the panels ("the dataflow, the UI and the code").

## The store

Pages written to `$TMPDIR` were deleted by macOS after about three days unused, with no warning
and no way to keep one. Artifacts now live in a store at `~/.claude/my-command/artifacts/`: one
`<slug>.html` per page and one `index.json` recording each page's slug, subject, created and
expiry times (`null` = kept), path, and `--from` sources.

- Every run starts with `my-command-tools artifact gc`, which deletes expired throwaway files.
  It never deletes a kept entry or anything outside the store. Nothing runs in the background.
- A throwaway page opens with a banner naming its expiry date and the command that keeps it,
  `my-command-tools artifact keep <slug>`.
- Keeping takes a slug or words from the subject. A kept page stays in the store unless `--out`
  moves it. Words that match more than one entry are refused, and the matching entries are listed.
- `my-command-tools artifact <new|list|keep|extend|gc>` owns the index. `/artifact --keep`,
  `--extend` and `--list` are thin wrappers over it.

## The command-run template

`--template command-run` builds a walkthrough of one command run. The panels are fixed to
`flow`, `code` and `ui` (plus `narration`). Every flow node has one of four kinds, and the
page shows a legend for them:

| Kind | Node |
|---|---|
| `command` | The command being walked, and any command it runs inline |
| `verb` | A toolkit verb, `my-command-tools <verb>` |
| `git` | A `git` or `gh` call |
| `agent` | A subagent, by its definition name |

Steps follow the command's `## Step` headings, plus one step for its main stop or failure. The
`code` panel shows excerpts of `src/commands/<name>.md` and the verbs that do the work, and each
step's claim cites the `path:line` it highlights. Each elision is a toggle that expands the
hidden lines in place from a full copy of the file embedded in the page. The `ui` panel shows the invocation, the
`STEP n/N` marker for each step, and the closing report.

It is a flag rather than a second skeleton because a command run needs different data, not a
different player. The panel cards, the player code and the verify checks are shared, so one
skeleton file is kept in two places instead of four.

Every command has a walkthrough built with it, kept at `docs/guide/walkthroughs/<name>.html`.
Each command's guide page embeds its walkthrough in a frame, with a link that opens it full
screen in the same tab. The full-screen page has a "Back to guide" link, also on Escape, that
returns to the command's Walkthrough tab. `pnpm check:guide` fails when a command has none.

## Behavior

The artifact is one ordered step list shown through panels. Each step is one object; a panel
reads only its own fields.

| Panel | Shows |
|---|---|
| `narration` | Step title, body and claim badge. Always on. |
| `flow` | Nodes, edges and animated packets |
| `ui` | What the end user sees: bubbles, a status line, an error |
| `code` | Source tabs with the lines this step runs highlighted |
| `wire` | What crosses a boundary: an HTTP exchange, SSE frames, an event |
| `evidence` | Measured numbers beside the step |
| `compare` | Before and after, as marks on one step list |

The panel set is inferred from cues in the request and the sources — "UI" adds `ui`, a trace URL
adds `evidence`, two refs add `compare` — and the flags only override it. The first message
states the set and the output path, so a wrong guess costs one correction.

The run goes **Resolve → Gather → Script and tag → Render → Verify**. Gather reads the
repository's own docs for the subject first and uses its own route to measured data. Script
writes one step per moment, as many as the subject needs, plus a failure or edge step when the
subject has one. There is no fixed count, so a simple flow stays short and a complex one is not
squeezed.

Every step carries a claim tagged `code` (with `path:line`), `measured` (with its source) or
`illustrative`, and the page marks the illustrative ones. A performance, cause or blame claim is
never illustrative: it is sourced or cut.

Render starts from a player skeleton shipped as a reference file and replaces only its data.
The page is one file with no CDN, font, fetch or server. From 700×600px up it fits the screen:
every panel shows at once in a CSS grid with the dataflow in the largest cell, the text scales
with the viewport, and the page does not scroll; the code card scrolls vertically inside its own
box. A smaller screen, or a frame, gets a scrolling
page that holds a 375px minimum width so it fits most phones. Code, wire frames and evidence
values wrap inside their card rather than scrolling sideways. The page has a light and a dark
theme and shares the guide's saved choice. Verify runs `node --check` on each inline script, checks every code marker
and node/edge id, and steps through the page headless with `playwright-cli` when it is
installed, once at 1440×900 and once at 375px wide, failing on a page that scrolls at the first size or
overflows sideways at the second. It
serves the page with `my-command-tools app start --static`. **On a branch other than the default,
it also leaves evidence `/pr` can publish:** it asks `my-command-tools shots dir` where to save
screenshots of the first step, the last step and the 375px view, reads each back into a `saw:`
line, and records them with `my-command-tools shots record --tier playwright`.

In this repo, `pnpm check:guide` holds each command-run walkthrough in `docs/guide/walkthroughs/` to
its command: an excerpt line or marker the command no longer has fails the check, so does a
full source copy that no longer matches its file (`node scripts/build-guide.mjs` rewrites it), and so does a
change to the command, its Codex skill or its feature doc that nobody re-stamped in
`docs/guide/links.json`.

No secrets, `.env` values or customer data go in the file, and labels use real class, route and
config names.

## Related

- Command source: `src/commands/artifact.md`
- Codex skill: `skills/artifact/SKILL.md`
- Store verb: `src/toolkit/verbs/artifact.mjs`
- Player skeleton: `src/references/artifact.md` (Claude) and
  `skills/artifact/references/player.md` (Codex and Copilot)
- Walkthroughs: `docs/guide/walkthroughs/<name>.html`, one per command, embedded by `docs/guide/index.html`
- Feature: [diagram](diagram.md) — the static, one-diagram counterpart for a pull request
- Spec: [Adding a command](../specs/adding-a-command.md)
