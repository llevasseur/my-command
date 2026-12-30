---
type: spec
title: Checking a run's claims and deploy
description: How /god, /task, /manage, /work and /dev check a final report against what the run did, how the deploy after a merge is read, and how a wave of units goes on while its checks run.
tags: [process, commands, agents, merge, deploy]
timestamp: 2026-12-29
updated: 2026-12-29
dirty: true
---

# Checking a run's claims and deploy

## Summary

A run writes its own report, so a mistake in the report has no other reader. The mistakes are
of a few kinds: a test or a measurement that never ran, a scope wider than what was tested, a
number nobody counted, behaviour stated from a guess, and "live" said after a merge alone. Two
checks catch them. A separate agent compares the report with a record of the run, and a script
reads the deploy from GitHub. Neither one blocks or undoes a merge.

## Who checks, and when

| Run | Claims | Deploy |
|---|---|---|
| `/god`, started directly | Step 8, before its report | Step 8, after the claims |
| `/task`, started by a person or by `/fb`, `/docs`, `/truncate`, `/improve`, `/correct` | Step 3, after `/pr` and before the teardown | none, because nothing merged |
| `/god`, `/task` or `/fb` with `--defer-checks` | none: the report says they are not checked yet | the same |
| `/manage`, `/work` | each unit's, beside the waves, then the lines its own summary adds | each merged unit's |
| `/dev` | reuses `/manage`'s results, then the lines it adds | reuses `/manage`'s and `/god`'s |

`--defer-checks` is the only signal. A command that will check later types it on each run it
dispatches, and `/review`, `/fb` and `/wayfinder` pass it on. A run never guesses from its
context that somebody else will check.

Wrappers such as `/fb` and `/docs` have no check of their own. They repeat what `/task` checked
without making it stronger, and take anything they add from a command's output.

## The claim check

1. `my-command-tools claims record` reads the run's transcript and writes a private folder: the
   draft with numbered lines, a record of each call and its result, the full calls, and the
   rules. A script makes the record. It leaves out what the run and its agents said along the
   way, because a summary is not evidence, and it masks secrets. A brief, a notice and an
   agent's result stay in, labelled as no proof.
2. A fresh `mycommand-grader` reads that folder and replies with the claims the record does not
   back, each with the nearest evidence. The definition has only `Read`, `Glob` and `Grep`.
3. The run settles, removes or rewords each one. There is one round.
4. `my-command-tools claims end` deletes the folder.

The rules live in one section, `claim-rules`, and the steps in one snippet,
`shared/claim-check.md`, so the commands cannot drift apart. `/observer` has other needs: it
grades a finished run in full and refuses one that is still going, so this check has its own
verb and shares only the transcript code and the grader definition.

**Cost.** The record is cut to 80,000 characters, and the rules allow about ten short lookups
in the full calls. That is what keeps one check well under the price of the change it checks.

**Codex** uses the active thread’s rollout and the agents identified by its spawn results.
A PR wake continues the same run. Missing agent evidence is listed as a gap.
Without usable tool results or an independent grader the report says what went unchecked and why.

### When the code is wrong

An unsupported claim is usually a wrong sentence. The reply marks `codeWrong` only when
evidence shows that the finished change does not do what the claim says.

- **`/task`** fixes it once on the same branch, because its PR is still open.
- **`/god`**, started directly, has merged already. It says so, and gives a `/god` command to
  copy that must reproduce the problem first. It never starts that run.
- **`/manage` and `/work`** dispatch one fix unit, as below.

## The deploy check

`my-command-tools deploy-check --pr <number>` finds the workflow runs the merge commit started
and waits for the ones that deploy. The answer is `passed`, `failed` with the failed step,
`replaced` by a newer deploy that contains the commit, `running`, `none` or `unknown`. A report
calls a change live only when the answer says `live: true`.

**The limit is five minutes after the merge, not after the call.** The deploy runs on GitHub
while the claim check runs here, so the two waits overlap without a background process. A check
made an hour later has nothing left to wait for.

The verb finds a deploy by name, in the workflow, its jobs or its steps. `matched` lists what it
took for one, and `--workflow <file>` names one that no name gives away. It reads only GitHub
Actions. A deploy that another service starts from a push reports `none`. A request GitHub does not answer
makes the reading `unknown`, and it is tried again until the limit.

No run changes a secret or a repository setting, or re-runs a deploy, to fix a failure.

## Waves do not wait

A dependent unit needs its blocker's merge, not the check of its report. `/manage` and `/work`
follow the `unit-checks` section:

1. Each unit runs with `--defer-checks` and returns once its PR is merged and pulled, or open.
2. The checkers go out in the same turn as the next wave. `deploy-check --limit 0` reads each
   deploy once before a wave and waits for nothing.
3. A `codeWrong` claim that holds, or a failed deploy, makes the unit broken. Units that depend
   on it and have not started are held. Running and independent units carry on. A claim that is
   only unsupported holds nothing.
4. One fix unit goes out beside the next wave. It reproduces the problem first and changes
   nothing when it cannot. A failed deploy gets one only when the code caused it.
5. The merged fix goes into each open dependent branch with `/mc`, in dependency order, and
   never while that branch's own unit is working. Then the held units start. A fix on a PR that is
   still open merges nothing, so they start from that branch once it is pushed.
6. One attempt per broken unit. When it fails, the dependents stay held and the report says why.

The checkers share a turn with the next wave instead of using a background agent, so the whole
result returns in one place and the same steps work where a background agent is refused.

## Related

- Commands: [god](../features/god.md), [task](../features/task.md),
  [manage](../features/manage.md), [work](../features/work.md), [dev](../features/dev.md)
- The grader's other job: [Observer grading](observer.md)
- Verbs: [Command toolkit](command-toolkit.md#claims)
