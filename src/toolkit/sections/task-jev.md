<!-- Printed by `my-command-tools section`; part of /task. -->

### The `--jev` record-only pass

This run sees the outcome (which gate failed, what review found, the verdict), so recording the answers beside it builds the outcome-labelled corpus the proxy store lacks (ADR 0014). **Nothing acts on an answer** (ADR 0008; promotion is per question set, and none is promoted here). Two sites are wired, `step-2.5/complexity` and `step-2.6/surface`, both `acts: false`. The runtime is the toolkit's `judge-run` library.

1. **Both gates or nothing:** `TYPESAFE_API_KEY` set and `--jev` passed. With no key, say nothing at all, not even a report line (`gate()`'s `silent` contract).
2. **`--dry-run` is ungated and comes first:** print each wired site's exact body (from the same `buildRequest` the live path posts) and host, then send nothing.
3. **Open the recorder first:** `my-command-tools jev-record start` prints a `url`; pass it as every call's `endpoint`. No recorder means ask nothing and report `not-recorded`. End with `my-command-tools jev-record stop --session <name>`.
4. **Cap spend per run** with `MY_COMMAND_TASK_JUDGE_TOKEN_CAP` (conservative when unset), not the process-wide `MY_COMMAND_JUDGE_TOKEN_CAP`.
5. **State is path- and diff-shaped only:** `changedFiles` (array of paths) plus a bounded shape-only digest per file; Step 2.6's site adds whether each path matched a `routes` glob. Without `changedFiles` the per-file site asks nothing and reports `no-questions`. No goal, prose, or transcript.
6. **Write the answers into Step 4's report** under a `jev:` line that ends by saying nothing acted. Any failure (refused key, rejected body, timeout, answer below the floor) is reported and changes nothing else.
