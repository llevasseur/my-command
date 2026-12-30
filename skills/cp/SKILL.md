---
name: cp
description: Compose another skill's invocation from a prompt and copy it to the system clipboard, without running it. Inside T3 Code, start it in a new thread instead.
---

# Copy a prompt to the clipboard

Hand the user a ready-to-paste invocation of another workflow, or start it in a
new thread inside T3 Code. Never run that workflow in this session, load its
`SKILL.md`, or print the composed text. Spend as few tokens as possible.

1. **Restore, with `--again` / `-a`.** This flag short-circuits everything below:
   no composing, no reading, no enrichment, and no target skill or prompt
   arguments. One shell call puts the last copy back on the clipboard without
   spending tokens on its text:

   ```bash
   my-command-tools stash restore
   ```

   An optional slot number reaches an older ring entry — `--again 2` is
   `my-command-tools stash restore 2`, valid through slot 4. The verb detects the
   clipboard sink itself, so there is nothing to substitute per platform. If the
   slot holds nothing it says so and leaves the clipboard alone: repeat that
   plainly and write nothing rather than copying an empty clipboard — that run has
   no slot to name, because the verb reported a failure instead of an entry. A
   restore that succeeded names the slot it read; carry that number into the
   report. Then stop.
2. **Compose.** The first argument token names the target skill (`$name` or a bare
   name); the rest is the prompt. Rewrite it to stand alone for an agent that
   cannot see this conversation — resolve pronouns, name files, branches, and PR
   numbers, keep every stated constraint, and add no scope. Keep the user's flags
   as typed. With `--verbatim` / `-v`, copy the prompt unchanged.
3. **Inside T3 Code, start a thread instead of copying.** This step applies when
   this session has T3 Code's `create_threads` tool and the user did not pass
   `--clip` / `-c`. Look for the tool by name, bare or under a server prefix such
   as `mcp__t3_code__`. If this host loads tools on demand, search for it before
   deciding it is missing. Make one call:

   ```
   create_threads({threads: [{title: "$<skill> <short summary>", prompt: "$<skill> <composed prompt>"}]})
   ```

   Pass no `target`: the new thread inherits this project, branch, worktree and
   model, and starts working at once. Skip step 4, because nothing is stashed or
   written. Report `Done!` followed by the thread's `link` exactly as the tool
   returned it, then at most one short line naming the direction taken. If the call
   fails, say so and do not retry it, since the thread may already exist. Without
   the tool, or with `--clip`, go on to step 4. `--clip` belongs to this skill, so
   leave it out of the composed prompt.
4. **Copy.** Two calls. Write `$<skill> <composed prompt>` to
   `~/.claude/cp-compose-<unique>.txt` with the file-writing tool, spelling the home
   directory out, then hand that same path to the stash — it rotates the ring,
   installs the line as the newest entry, and feeds the clipboard from it, so the
   stash and the clipboard carry identical bytes and a later copy can be undone
   with step 1:

   ```bash
   my-command-tools stash write --content-file /Users/<you>/.claude/cp-compose-<unique>.txt --consume
   ```

   **`<unique>` is minted for this invocation and never reused** — the UTC date and
   time to the second plus a few random characters, so
   `cp-compose-20260816-142455-9f2c.txt`. A file-writing tool that refuses to
   overwrite what the session has not read turns a *fixed* compose path into a
   guaranteed failed call on every run after the first, followed by a read of the
   previous — unrelated — prompt just to earn the overwrite. A path that cannot
   already exist never meets that precondition.

   **`--consume` is not optional.** The compose file is a hand-off, not a document:
   once its bytes are in the ring the verb deletes it. The unique name is what makes
   the write succeed; deleting it keeps one file per run from piling up under
   `~/.claude`.

   **The entry travels as a file path, never as a shell-composed string.**
   Composing a file in the shell is refused inside an isolated worktree, which is
   where this skill is often invoked from, and an argument would need every quote,
   backslash, and newline escaped correctly. The file-writing tool takes the
   content literally and the verb copies the bytes.

   **The rotation belongs to the verb because a loop cannot be allowlisted.** An
   isolated session refuses a loop-computed path even under `~/.claude`, and a
   snippet that differs on every run can never be allowlisted (ADR 0026).

   The stash write happens on every platform; only the clipboard call is
   platform-detected, and the verb does that itself — `pbcopy`, `wl-copy`,
   `xclip -selection clipboard`, `clip.exe`. With no clipboard sink the stash is
   written anyway: print the composed line and say why.
5. **Report.** A thread started in step 3 has its own report there. Otherwise,
   `Done!` followed by the slot the copy is in — `Done! 0` — then at
   most one short line naming the direction taken. Nothing else. The slot is what
   reaches that copy again without recomposing it: `--again 0` puts the newest
   entry back, and every later copy shifts it one slot older. Take the number from
   the verb's own report — a compose names the slot it wrote, a restore the slot it
   read — never from a guess. The one reply that carries no slot is a restore
   against an empty slot: nothing was copied, so there is no entry to name and the
   reply is that failure alone.

The stash is plain text under `~/.claude` only — never markdown, a doc artifact,
or anything inside the repository. The ring is five deep: `cp-last.txt` plus
`cp-last.1.txt` through `cp-last.4.txt`, oldest dropped on each copy. For
recovery with no agent at all, add to `~/.zshrc`:

<!-- not-run: a shell function the user pastes into ~/.zshrc; no agent ever executes it -->

```bash
cpagain() { pbcopy < ~/.claude/cp-last.txt; }
```

or the slot-aware variant, `cpagain() { pbcopy < "$HOME/.claude/cp-last${1:+.$1}.txt"; }`.

Never read files, search, or inspect git to enrich the prompt, and never verify
the target skill exists — an unknown name goes to the clipboard as typed. If the
arguments are too vague to compose, ask one focused question and write nothing.

## Closing turn

Close the run in a text-only turn: one final message with text and zero tool
calls, sent after the last tool call returns. Only such a message records an
outcome. How the run ends depends on how it was invoked:

- Invoked directly by the user, or dispatched as a subagent: close in a
  text-only turn.
- Invoked inline by another workflow in the same session: this run hands back
  without spending a text-only turn. Write the report and the return marker as
  text in the same message as the invoker's next tool call; a text-only turn
  there would strand the invoker's remaining steps.

In every case:

- Anchor the ending before the first tool call: add "close the run in a
  text-only turn" (inline: "hand back to the invoking workflow in its next
  turn") to the todo list as its own last item. Mark it done in the same turn as
  the last real work, never in a tool call of its own.
- Every exit goes through this step: shipped, nothing to do, a gate failing,
  blocked, refused, or waiting for an answer. A run that stopped early says
  where it stopped and what is on the branch.
- The first line states the outcome on its own. Detail follows.
- The last line, alone and written exactly once, is `RETURN` and the name this
  run was invoked under.
- User messages, and recap prompts or notices after a compaction, get a
  text-only reply before any more tool calls. A compaction boundary is a
  checkpoint, not an ending: say where the run stands, and restore the anchor
  if it was lost.
- After a message to another agent or a subagent's result returns, close in a
  message of your own. Their output is not this turn.
