Only a message with text and zero tool calls ends the turn and records an outcome.

- **Typed by the user, or dispatched with the `Agent` tool:** after the last tool call returns, close in a text-only turn.
- **Invoked by another command with the `Skill` tool:** this run hands back without spending a text-only turn, which would strand the parent's remaining steps. Put the report and marker as text in the same message as the parent's next tool call.

Either way:

- Anchor it before the first tool call: make "close the run in a text-only turn" (nested: "hand back to the invoking command in its next turn") the last todo item. Mark it done alongside the last real work, never in a call of its own.
- Every exit closes this way: shipped, nothing to do, a failed gate, blocked, refused, or waiting for my answer. An early stop says where, what is on the branch, and `/revive <thread id>` when known.
- The first line states the outcome on its own. The last line, alone and written once, is `RETURN /<command>`, the name this run was invoked under, with any namespace prefix.
- Answer my messages, and recap prompts or notices after a compaction, in text before more tool calls: say where the run stands, and restore a lost anchor. A compaction is not an ending.
- A `SendMessage` or `Agent` result is not this close. Write your own.
