---
type: spec
title: Running inside T3 Code
description: How the commands behave when T3 Code hosts the agent — PR linking, PR waits, dispatch, whose worktree a run works in, /cp as a thread launcher, and the t3-preview tier /verify hands its verifier.
tags: [process, host, t3, worktree, verify]
timestamp: 2026-12-08
updated: 2026-12-30
dirty: true
---

# Running inside T3 Code

## Summary

[T3 Code](https://t3.codes) is a desktop app that hosts Claude Code and other agents in threads.
It runs the same harness, so every command installs and works unchanged, and it adds
`mcp__t3-code__*` tools for things the commands otherwise do by hand: threads, worktrees, PR
watching, and a browser. The commands that open PRs, wait on CI, dispatch units, or make
worktrees point at the `t3-host` section, which `my-command-tools section t3-host` prints. It
applies only when those tools are present, so on a device without T3 nothing changes. T3 also
hosts Copilot CLI, which gets its own port of the section, described below. Nothing in the wizard is T3-specific: the
snippet is expanded into the command files before they ship, and the verifier's new tools are in
its definition, which every Claude install already copies.

## What changes inside T3

| Concern | Outside T3 | Inside T3 |
|---|---|---|
| A PR the run opens | `my-command-tools pr` | the same, then `link_pull_request`, so the thread's PR panel shows it |
| Waiting on CI | `gh pr checks --watch`, or `Monitor` | the thread's run calls `watch_pull_request` and ends its turn; T3 wakes it. Subagents keep `--watch` |
| Dispatching units | `Agent` with `subagent_type` | unchanged; `delegate_task` only when the user asks for another provider or a background unit |
| A fresh worktree | `worktree begin` under `.claude/worktrees/` | the thread's own T3 worktree, adopted with `worktree begin --adopt`; `--mc-worktree` opts out |
| `/cp` | composes and copies to the clipboard | composes and starts it in a new thread with `create_threads`; `--clip` opts out |
| `/verify`'s browser | `playwright-cli` | T3's preview browser, tier `t3-preview`, with an MP4 per round |

"The thread's run" is the command the user typed into a T3 thread plus everything it invokes
inline with `Skill`. A subagent is not woken by T3 and cannot move its thread, so a run dispatched
with `Agent` follows the command as written.

## Worktrees: what was tested

Three throwaway threads were run against this repository on 2026-12-08, each on a fixture branch
cut from `origin/main`, and removed afterwards.

1. **`worktree begin`, then `t3_worktree_handoff` into it.** The handoff refused:
   `Branch 't3test/handoff-a' already exists and is checked out at …/.claude/worktrees/t3test-handoff-a`.
   A handoff always cuts its own new branch into a new checkout under
   `~/.t3/worktrees/<repo>/<branch-slug>-<hash>`, so it cannot adopt a checkout MyCommand made.
   With a fresh branch name it worked, and the thread came back attached to T3's worktree.
2. **A thread launched in T3 worktree mode.** `t3_worktree_status` reported `attached: true`, and
   `my-command-tools state` read it as an ordinary task worktree (`worktree: true`). T3 ran no
   setup, because the project has no setup script configured: `node_modules/` and `dist/` were
   missing until `scripts/bootstrap-worktree.sh` ran. `worktree begin --existing` on the same
   branch failed with git's `already used by worktree`, which is why `--adopt` exists.
   `worktree end` found the T3 checkout and applied its usual unpushed-work refusal.
3. **A new thread bound to a MyCommand worktree** (`t3_thread_launch` with `existing_worktree`).
   This worked: the thread attached to the `.claude/worktrees/` checkout, which is the way to give
   a MyCommand-made worktree a thread whose panels follow it.

The diff panel, PR panel and terminal follow the thread's `worktreePath`. In all three cases that
was the attached checkout, and a thread that never attached kept the project root.

**Decision.** T3's worktree is the default for the thread's run. It is the only checkout the
app's panels follow, and T3 cannot rebind a running thread to any other. MyCommand keeps the
bootstrap, the `shotsDir` and the run contract by adopting that checkout rather than making its
own. `--mc-worktree` restores MyCommand's own flow, and branches that already exist always use it,
because a handoff only cuts new ones. Teardown leaves a T3 worktree in place: the thread is still
bound to it, and removing it would strand the thread. T3 does not remove it when the thread is
deleted either, so the run reports its path as still there, to be removed by hand.

**`/god` is the exception.** Once its PR is merged the checkout has no work left in it, so `/god`
removes the worktree and the local branch as its last action, also when another command such as
`/dev` started it. That command carries on from the main checkout. The thread stays tied to the
removed folder. On PR #236 both the folder and the branch were back after the next message
in the thread. T3 Code appears to have recreated them, which is not confirmed, so the report warns
about it instead of promising they stay gone.

## `/verify`: hand off the browser, or replace the loop

Two designs were compared, after driving T3's preview browser against a page served on a local
port: `preview_open` with an `environment-port` target, `preview_act` and `preview_wait_for` by
CSS selector, `preview_snapshot` for the accessibility tree, console and network log, a saved
PNG, and `preview_recording_start`/`stop` for an MP4.

- **Hand off the browser only.** `mycommand-verifier` keeps its contract, its single spawn, its
  verdict vocabulary and its read-back rules, and drives T3's browser instead of
  `playwright-cli`. Its screenshots go into the same `shotsDir`, and `shots record --tier
  t3-preview` makes them publishable on the PR the same way `playwright` ones are, with the last
  round's MP4 beside them. The cost is
  small: a tier name, eight tools in the verifier's list, and copying T3's PNG and MP4 out of
  T3's own data directory.
- **Replace the loop.** The parent run drives the preview tools itself. That loses the separate
  verifier context that keeps browsing output out of the repair context, the `shots record` that
  `/pr` publishes from, the baseline comparison, and failure ids. The only gain is that the user
  watches the browser in the thread's panel, and the hand-off design keeps that gain, since the
  verifier's tab belongs to the same thread.

The hand-off design is implemented. Two things are not yet proven. One is whether a subagent can
load the preview tools through `ToolSearch` when its definition lists them. The verifier falls
back to `playwright-cli`, then `http`, when they do not load. The other is whether `/pr` should
also attach the MP4. It does not today.

## Copilot CLI under T3 Code

T3 also hosts GitHub Copilot CLI, over ACP. The Copilot skills are built from the Codex skills,
which carry no T3 text, so the Copilot build adds its own port,
[`src/copilot/t3-host.md`](../../src/copilot/t3-host.md). [`patch.mjs`](../../src/copilot/patch.mjs)
appends it to exactly the Copilot skills whose Claude command points at the `t3-host` section, and
[`copilot-surface.test.mjs`](../../src/copilot-surface.test.mjs) fails when the two sets differ.
The rules are the Claude ones in Copilot's terms: `task` for `Agent`, a custom agent for
`subagent_type`, `worktree begin --host copilot`, and no `ToolSearch`.

- **The gate is the tool names, not the prefix.** A Copilot session lists T3's tools as
  `link_pull_request`, `watch_pull_request`, `delegate_task` and so on, bare or under a server
  prefix, so the section applies when any of them is present.
- **A wave stays in the foreground.** The host notes otherwise send a wave to the `task` tool's
  background mode. Inside T3 that mode is off, and `delegate_task` is only for a unit the user asks
  to run in the background or on another provider.
- **Outside T3, `/manage` retries a denied background unit once in the foreground**, and reports
  the denial as a host-permission limitation rather than a failure of the unit's work.
- **`mycommand-verifier` keeps T3's preview tools**, as `t3-code/<tool>` in its Copilot `tools:`
  list. Copilot ignores a tool name it does not recognise, so the agent loses only those tools
  outside T3, or if T3 names its server differently in a Copilot session, and falls back to
  `playwright-cli` as on Claude.

**What was observed, and the working hypothesis.** In one `/manage` run, two background
`mycommand-delegate` units had every shell call denied with "no permission response path was
available", `pwd` included, and foreground retries of the same units succeeded. Three foreground
`task` calls issued in one turn ran in parallel, so foreground dispatch costs a wave no
concurrency. A later background probe in the same session ran its shell fine. **The working
hypothesis**, not yet confirmed, is that no session-level approval had been granted yet and a
background agent has no route to ask for one. Background mode alone is not the cause. That is
why the rule is foreground under T3, where it costs nothing, and one foreground retry outside it.

## Not covered

- The Codex skills carry no T3 section, so `$task`, `$pr` and `$god` do not link PRs to the thread
  or wait with `watch_pull_request`. `$cp` is the exception: it starts a thread with
  `create_threads`, which a Codex session lists as `mcp__t3_code__create_threads`, with
  underscores.
- The server name T3 gives its tools in a Copilot session was not read off a live session, so the
  verifier's `t3-code/` prefix is unconfirmed.
- `/away` and the other commands that T3 makes unnecessary are unchanged.
