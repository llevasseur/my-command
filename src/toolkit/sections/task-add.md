<!-- Printed by `my-command-tools section`; part of /task. -->

### Parsing `--add`

A comma-separated list. Each entry is a command token (leading `/` optional) followed by a prompt saying how it relates to this run; the agent decides whether and when to invoke it. A comma starts a new entry only when a command follows it.

## Step 0 — Incorporate added commands

Only with `--add`, before Step 1.

1. Resolve each named command against what is actually installed (user, project, plugin); never infer it from the name. Skip any that is not found; that does not block the task.
2. Load each found command's instructions without invoking it, and combine them with its entry's prompt to decide whether, when, and how it belongs in this run.
3. Interleave the added commands with the built-in steps (never replacing one), keeping list order where several land at the same point. Report the updated pipeline, then follow it from Step 1.

At each added command's point: if the prompt's condition does not hold, skip it and say why; if the prompt is too vague to use safely, ask one focused question first; if the command fails, stop and surface the failure.
