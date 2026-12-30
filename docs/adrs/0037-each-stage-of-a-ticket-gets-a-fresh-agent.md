---
type: adr
title: Each stage of a ticket gets a fresh agent, and subagents read files in parts
description: A dispatched /god gives the build to one agent and /review gives the fixes to another, joined by a handoff note, a plan carries a short context list, and a hook refuses a subagent's large file read once.
tags: [process, commands, agents, hooks, decisions]
timestamp: 2026-12-30
decided-by: /task
ratified: false
needs-human: true
---

# Each stage of a ticket gets a fresh agent, and subagents read files in parts

## Status

Accepted. **Written by `/task`, not ratified by a human**, under
[ADR 0005](0005-agent-authored-decisions-are-marked-in-frontmatter.md). `needs-human` is set
because the read limit is a judgement, not a measured optimum, and because the change also reaches
runs that `/dev` did not start.

## Context

One measured `/dev` run took 17.5 hours, with 17 tickets and 90 agents, and used 482 million
tokens.

- About 90% were cached rereads. At list price those are an estimated fifth of the cost, and
  writing new text into the cache is over half.
- Ticket agents often grew to about 365,000 tokens. Over 60% of all tokens were in calls that
  carried more than 200,000.
- 1,882 of 5,814 shell results were over 10,000 characters. They held 77% of all shell output, and
  most of it was agents printing files.
- About 18 million tokens were cached a second time, almost all after a wait of more than five
  minutes.

A ticket agent built the change, waited for the review, applied the fixes, waited for CI and
merged, all in one context. Each wait let the cache of that whole context expire.

## Decision

1. **The build and the fixes go to different agents.** A `/god` that was itself dispatched gives
   `/task` to a builder. `/review` gives the valid findings to another agent, which runs `/fb`.
   `/god` spends its CI repair rounds the same way.
2. **A handoff note joins them.** It has five headings: where, asked, built and why, proved, open.
   A check is listed with the commit it ran on. The sender leaves the branch alone until the
   receiver returns, so the branch still has one owner at a time.
3. **Each plan ends with a Start here list.** It has at most ten files, line ranges and decisions.
   `/dev` fills it from what the grill already opened. The ticket's agent can always look further.
4. **A hook limits file reads in subagents.** `PreToolUse` refuses a call that would print more
   than 12,000 bytes of one file, or 24,000 bytes in one shell call. It covers `Read`, `cat`,
   `head`, `tail` and `sed -n`. Each agent is refused a file once.

## Why these forms

**The builder is separate only in a dispatched `/god`.** A `/god` typed by a person may need to
move its T3 Code thread into a worktree, which an agent cannot do for it. Its `/task` stays in the
session. The fix agent has no such limit, so every `/review` uses one.

**The limit refuses a call and does not shorten its output.** A shortened file looks complete to
the agent that reads it. A refusal says how large the read is and how to find the lines.

**`grep` and piped output are not limited.** Their size is unknown until they run, and a gate must
not guess.

**No relevance ranking.** The person who charts a ticket has just read the code it needs, so a list
written then costs little. A ranking would be a second thing to build and to be wrong.

## What it costs

The limit costs one extra call for each large file an agent really needs whole. A new agent loads
its command text and the note again, and it does not know what the builder left out of the note.
