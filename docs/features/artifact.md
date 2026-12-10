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
- `--out <path>` — a `.html` file, or a directory that receives `index.html`. Default: the
  repo's bundle when `my-command-tools bundle where` finds exactly one, where the verified page
  is filed as an `artifacts` entry with `bundle new --attach`; otherwise the scratch directory,
  `${TMPDIR:-/tmp}/my-command/artifacts/<slug>.html`, never the repository.
- Free text — the subject, and often the panels ("the dataflow, the UI and the code").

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
writes 8 to 15 steps, plus one failure or edge step when the subject has one.

Every step carries a claim tagged `code` (with `path:line`), `measured` (with its source) or
`illustrative`, and the page marks the illustrative ones. A performance, cause or blame claim is
never illustrative: it is sourced or cut.

Render starts from a player skeleton shipped as a reference file and replaces only its data.
The page is one file with no CDN, font, fetch or server. Verify runs `node --check` on each
inline script, checks every code marker and node/edge id, and steps through the page headless
with `playwright-cli` when it is installed.

No secrets, `.env` values or customer data go in the file, and labels use real class, route and
config names.

## Related

- Command source: `src/commands/artifact.md`
- Codex skill: `skills/artifact/SKILL.md`
- Player skeleton: `src/references/artifact.md` (Claude) and
  `skills/artifact/references/player.md` (Codex and Copilot)
- Feature: [diagram](diagram.md) — the static, one-diagram counterpart for a pull request
- Spec: [Adding a command](../specs/adding-a-command.md)
