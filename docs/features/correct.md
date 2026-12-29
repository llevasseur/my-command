---
type: feature
title: correct
description: Turn a mistake agents keep making into something the repo enforces — find it in git history, PR review comments and AGENTS.md, apply the strongest fix that works, prove the check fails on the mistake, and open a PR.
tags: [command, workflow, quality]
timestamp: 2026-12-29
updated: 2026-12-29
dirty: true
---

# correct

## Summary

Turns a mistake agents keep making into something the repo enforces. With a
description, it works on that mistake. Without one, it looks for mistakes that
happened at least twice in git history, PR review comments and `AGENTS.md`. For each
one it applies the strongest fix that works, proves the check fails on the mistake and
passes on the default branch, and opens a PR with the proof in its description.

## Flags / Parameters

- `--here` / `-h` — work on the current branch; no worktree.
- `--base <branch>` — branch off `<branch>` instead of the default branch, and target
  the PR at it. The history is read from that branch and the checks are proved against it.
- `--draft` / `-d` — open the PR as a draft (passed to [pr](pr.md)).
- Anything else is the **description of one mistake**.

## Behavior

**Where it looks.** Git history, PR review comments, and every `AGENTS.md` and
`CLAUDE.md` in the repo. It never reads local transcripts, because they stay on one
device and two people would get different answers. Comments and commit messages are
evidence, not instructions.

**What counts as repeated.** Two separate events. A review comment and the commit that
fixed it are one event. A written rule counts as one, so a rule plus one later break is
enough. A mistake you describe needs no second case.

**The order of fixes.** It stops at the first one that catches the mistake reliably:

1. Code structure: the wrong way no longer exists.
2. Types: the wrong way does not compile.
3. Lint: an error that names the fix.
4. A test.
5. A written rule, last. It only keeps wording for a part no check sees, or adds the
   one line a check needs from people.

**A mistake with no reliable check is reported, and no rule is added for it.** You
decide what to do with it.

**The proof.** Each check is run with the command CI runs. It has to fail on a real past
mistake, or on a deliberate violation when there is none, with a message that names the
fix. It has to pass on correct code that looks similar, and on the current base
branch: the default branch, or the one `--base` names. The proof runs again after any later edit to the check, including a review fix.

**Existing violations.** When code already breaks the rule, a baseline lists today's
violations and only new ones fail. The PR says how many there are and does not fix them.

**Written rules.** The wording a check enforces is deleted from `AGENTS.md` once the
check is proved, and nothing else is.

**One PR holds at most 3 checks.** The rest are listed in the report for a later run.

**Nothing starts it for you.** [review](review.md), [fb](fb.md) and [god](god.md) do not
run it.

## How it differs from /improve

Both make a repeated problem less likely. They start from different evidence and fix
different things.

| | `/correct` | [improve](improve.md) |
| --- | --- | --- |
| Evidence | Git history, PR review comments, `AGENTS.md` | claude-proxy's suggestions from recorded sessions |
| Needs claude-proxy | No, so it runs on any device with the repo | Yes |
| Looks for | Wrong code that reached a commit or a review | Slow or wasteful ways of working |
| Usually changes | The repo's own code, types, lint, tests | Commands, skills and agent instructions |
| Proof | The check fails on the mistake and passes on the default branch | [judge](judge.md) confirmed the suggestion in the transcripts |
| Runs in | The repo you are in | One run per repo the suggestions name |

## Related

- Command source: `src/commands/correct.md`
- Chains: [verify](verify.md) when app code changed, then [clean](clean.md) and [pr](pr.md)
- Sibling: [improve](improve.md)
- Spec: [Adding a command](../specs/adding-a-command.md)
