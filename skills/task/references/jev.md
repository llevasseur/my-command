# `--jev`: the record-only judgement pass

Part of the task workflow; follow it only when the run carries `--jev`.

This run sees the outcome (which gate failed, what review found, the verdict), so recording the judgement layer's answers beside it builds the outcome-labelled corpus the proxy store lacks (ADR 0014). **Nothing acts on an answer** (ADR 0008; promotion is per question set, and none is promoted here). Two sites are wired, `step-2.5/complexity` and `step-2.6/surface`, both `acts: false`. The runtime is the toolkit's `judge-run` library.

1. **Both gates or nothing:** `TYPESAFE_API_KEY` set and `--jev` passed. With no key, say nothing at all, not even a report line.
2. **`--dry-run` is ungated and comes first:** print each wired site's exact body (from the same `buildRequest` the live path posts) and host, then send nothing.
3. **Open the recorder first:** `my-command-tools jev-record start` prints a `url`; pass it as every call's `endpoint`. No recorder means ask nothing and report `not-recorded`. End with `my-command-tools jev-record stop --session <name>`.
4. **Cap spend per run** with `MY_COMMAND_TASK_JUDGE_TOKEN_CAP` (conservative when unset), not the process-wide `MY_COMMAND_JUDGE_TOKEN_CAP`.
5. **State is path- and diff-shaped only:** `changedFiles` (array of paths) plus a bounded shape-only digest per file; step 2.6's site adds whether each path matched a `routes` glob. Without `changedFiles` the per-file site asks nothing and reports `no-questions`. No goal, prose, or transcript.
6. **Write the answers into step 4's report** under `jev:` lines after what shipped, ending by saying nothing acted. Any failure (refused key, rejected body, timeout, answer below the floor) is reported and changes nothing else.

## Site 1 — the pre-verify complexity triage

After step 2.5's lint and before step 2.6, ask the `complexity-triage` set **one `noul` per changed file**: is the change to this file complex enough to warrant a rework pass before it is verified? The site is `step-2.5/complexity`, `acts: false`, and **nothing reads the answers back**. No rework pass is scheduled and none is withheld.

**A row nobody can attribute to its own file is dropped rather than scored** (ADR 0011): a red verdict or a later repair commit can be about the run rather than the file. The triage asks about a bounded number of files per run, so a sweeping branch cannot compose a request the endpoint refuses whole.

## Site 2 — the served-surface question

At step 2.6's second skip condition, ask whether the diff reaches a surface the app serves. Record the answer **beside what the `routes` glob decided, in the report and nowhere else**. The glob still decides.
