---
type: spec
title: Running inside T3 Code
description: How the commands behave when T3 Code hosts the agent — PR linking, PR waits, dispatch, whose worktree a run works in, /cp as a thread launcher, and the t3-preview tier /verify hands its verifier.
tags: [process, host, t3, worktree, verify]
timestamp: 2026-12-08
---

# Running inside T3 Code

## Summary

[T3 Code](https://t3.codes) is a desktop app that hosts Claude Code and other agents in threads.
It runs the same harness, so every command installs and works unchanged, and it adds
`mcp__t3-code__*` tools for things the commands otherwise do by hand: threads, worktrees, PR
watching, and a browser. The shared snippet `shared/t3-host.md` is spliced into the commands that
open PRs, wait on CI, dispatch units, or make worktrees. It applies only when those tools are
present, so on a device without T3 nothing changes. Nothing in the wizard is T3-specific: the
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
bound to it, and removing it would strand the thread.

## `/verify`: hand off the browser, or replace the loop

Two designs were compared, after driving T3's preview browser against a page served on a local
port: `preview_open` with an `environment-port` target, `preview_act` and `preview_wait_for` by
CSS selector, `preview_snapshot` for the accessibility tree, console and network log, a saved
PNG, and `preview_recording_start`/`stop` for an MP4.

- **Hand off the browser only.** `mycommand-verifier` keeps its contract, its single spawn, its
  verdict vocabulary and its read-back rules, and drives T3's browser instead of
  `playwright-cli`. Its screenshots go into the same `shotsDir`, and `shots record --tier
  t3-preview` makes them publishable on the PR the same way `playwright` ones are. The cost is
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

## Not covered

- The Codex skills carry no T3 section. T3 can host Codex as well, but `codex` was not installed
  on the device this was built on, so nothing could be tested there.
- `/away` and the other commands that T3 makes unnecessary are unchanged.
