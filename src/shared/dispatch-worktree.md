### Make the workspace here, before the subagent exists

A dispatched unit never creates or enters its own worktree. It starts at a repo root, where that call is refused, and every sibling in the wave would hit the same refusal (ADR 0023). For each unit:

- Run `my-command-tools worktree begin --branch <name> --bootstrap` here, before composing the prompt.
- Put `--worktree <path>` in the invocation, copied byte for byte from the `path` it prints.
- Add this line to the prompt: **`Work through absolute paths under that worktree. Do not create a worktree and do not call EnterWorktree.`**
- Keep teardown here: collect the wave, then end each branch's worktree from this session.

A unit dispatched without `--worktree` sets up its own workspace.
