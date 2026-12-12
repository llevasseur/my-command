# `--add`: weaving installed workflows into the run

Part of the task workflow; follow it only when the run carries `--add`.

## Parsing

A comma-separated list. Each entry is a workflow name (a leading `$` or `/` optional) followed by a prompt saying how it relates to this run; the agent decides whether and when to invoke it. A comma starts a new entry only when a workflow name follows it.

## Step 0 — Incorporate added workflows

Before step 1:

1. Resolve each named workflow against the skills actually installed on this device; never infer it from the name. Skip any that is not found; that does not block the task.
2. Read each found workflow's instructions without invoking it, and combine them with its entry's prompt to decide whether, when, and how it belongs in this run.
3. Interleave the added workflows with the built-in steps (never replacing one), keeping list order where several land at the same point. Report the updated pipeline, then follow it from step 1.

At each added workflow's point: if the prompt's condition does not hold, skip it and say why; if the prompt is too vague to use safely, ask one focused question first; if the workflow fails, stop and surface the failure.
