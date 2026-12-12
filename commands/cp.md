---
description: Compose another command's invocation and copy it to the clipboard, ready to paste into another agent — inside T3 Code, start it in a new thread instead
argument-hint: [--verbatim] [--clip] [--again [slot]] <command> <prompt>
allowed-tools: Bash, Write, ToolSearch, mcp__t3-code__create_threads
---

Put a ready-to-paste invocation of another command on the clipboard. **Never run that command, load its instructions, or print the composed text.** This command's whole point is to spend as few tokens as possible, so every step below is about what *not* to do.

<!-- include-block: shared/step-marker.md -->
**Open the first message of each step with `STEP <n>/<N>`.** Copy `<n>` from the `## Step` heading as written (`1.5` stays `1.5`, and `0` stays `0`). `<N>` is the number of `## Step` headings in this command. A command with no `## Step` headings writes no marker.
Every step you enter gets its marker, a fractional one such as `2.5` included. Write it once per entry, including a re-entry after a correction, and still name the step in prose.
<!-- /include-block -->

## Flags

- `--verbatim` / `-v` — copy the prompt exactly as typed; skip the shaping in step 2.
- `--clip` / `-c` — inside T3 Code, copy to the clipboard as everywhere else instead of starting a thread. Ignored outside T3 Code.
- `--again` / `-a` `[slot]` — restore the last copy to the clipboard from the stash instead of composing anything. Takes no command and no prompt. An optional slot number reaches an older ring entry (`/my-command:cp --again 2`).

## Steps

1. **Restore, with `--again` / `-a`.** This flag short-circuits the whole command: do not compose, do not read anything, do not enrich anything, and ignore any command or prompt tokens rather than acting on them. One Bash call, which spends no tokens on the text it restores:

   ```bash
   my-command-tools stash restore
   ```

   A slot number reaches an older ring entry — `/my-command:cp --again 2` is `my-command-tools stash restore 2`, valid through slot 4. The verb detects the clipboard sink itself, so there is nothing to substitute per platform. If the slot holds nothing it says so and leaves the clipboard alone — an empty clipboard is worse than whatever is on it now — so repeat that plainly and write nothing — that run has no slot to name, because the verb reported a failure instead of an entry. Then stop — steps 2 to 4 do not run. A restore that *succeeded* names the slot it read; carry that number into the reply the way a compose run does.
2. **Compose.** The first token of `$ARGUMENTS` is the target command (a leading `/` is optional); everything after it is the prompt. Rewrite the prompt so it stands alone for an agent that cannot see this conversation — resolve `this`/`that`/`it`, name files, branches, and PR numbers explicitly, and keep every constraint the user stated. Add no scope. Preserve any flags the user typed for the target command as typed. With `--verbatim`, use the prompt as given.
3. **Inside T3 Code, start a thread instead of copying.** When this session can call `mcp__t3-code__*` tools and `--clip` was not given, the receiving agent is one `create_threads` call away, so the clipboard is skipped. Load the tool with `ToolSearch` (`select:mcp__t3-code__create_threads`), then make one call: `create_threads({threads: [{title: "/<command> <short summary>", prompt: "/<command> <composed prompt>"}]})`. The new thread inherits this project, branch and worktree, and starts working at once. Nothing is stashed and nothing is written, so step 4's copy below does not run. The reply is `Done!` followed by the thread's `link` exactly as the tool returned it, plus the one optional line about direction. With no `mcp__t3-code__*` tool, or with `--clip`, copy as below.
4. **Copy.** Two calls, in this order — the stash and the clipboard end up carrying identical bytes, so a later copy from anywhere else can be undone with step 1. First write the composed line with the `Write` tool, spelling the home directory out — the tool does not expand `~`:

   ```
   Write({file_path: "/Users/<you>/.claude/cp-compose-<unique>.txt", content: "/<command> <composed prompt>\n"})
   ```

   Then hand that same path to the stash, which rotates the ring, installs the line as the newest entry, and feeds the clipboard from it:

   ```bash
   my-command-tools stash write --content-file /Users/<you>/.claude/cp-compose-<unique>.txt --consume
   ```

   **`<unique>` is a token you mint for this invocation and never reuse** — the UTC date and time to the second plus a few random characters, so `cp-compose-20260816-142455-9f2c.txt`. It costs nothing to produce and it is what makes the `Write` succeed on the first try. `Write` refuses to overwrite a file this session has not read, so a *fixed* compose path fails on every run that follows any earlier run: the file is still there from last time, the write is rejected, and the only way forward is to `Read` a couple of kilobytes of a completely unrelated prompt just to earn permission to overwrite it — one guaranteed failed call plus a stale read, in the command whose whole point is to spend as few tokens as possible. A path that cannot already exist never meets that precondition at all.

   **`--consume` is not optional.** The compose file is a hand-off, not a document: once the verb has copied its bytes into the ring it deletes it. A unique name is what makes the write succeed; deleting it is what keeps one file per `/my-command:cp` from piling up under `~/.claude` forever.

   **Read the slot out of the result — it is what the reply carries.** The call above prints one line — `stashed N bytes in slot 0` — and that line is where the number comes from. The same slot is a field on the `--json` payload, which this step has no reason to ask for. A compose always lands in the newest slot, so the number is always 0; it is read rather than assumed because a reply naming a slot it guessed is worse than one naming none.

   **The entry travels as a file path, never as a shell-composed string.** `cat > … <<'EOF'` composes a file in the shell, and that shape is refused outright inside an isolated worktree — which is where `/my-command:cp` is often invoked from — while an argument would need every quote, backslash, and newline in the prompt escaped correctly. `Write` takes the content literally and the verb copies the bytes, so nothing expands or escapes either way.

   **The rotation belongs to the verb because a loop cannot be allowlisted.** A worktree-isolated session refuses a loop-computed path even under `~/.claude`, and a snippet that is a different string on every run can never be allowlisted; `Bash(my-command-tools:*)` is (ADR 0026).

   The stash write happens on **every** platform; only the clipboard call is platform-detected, and the verb does that itself — `pbcopy`, `wl-copy`, `xclip -selection clipboard`, `clip.exe`, in that order. With no sink available the entry is stashed anyway and the result says so: repeat that and print the composed line — that is the only case where printing it is correct.

## Recovering without an agent

The stash is a plain file, so the cheapest recovery spends no tokens at all. Add to `~/.zshrc`:

<!-- not-run: a shell function the user pastes into ~/.zshrc; no agent ever executes it -->

```bash
cpagain() { pbcopy < ~/.claude/cp-last.txt; }
```

Or the variant that takes an optional slot number matching the ring:

<!-- not-run: a shell function the user pastes into ~/.zshrc; no agent ever executes it -->

```bash
cpagain() { pbcopy < "$HOME/.claude/cp-last${1:+.$1}.txt"; }
```

`cpagain` restores the most recent copy, `cpagain 2` the entry two copies back.

## Notes

- Never read files, grep, or touch git to enrich the prompt. Whatever is already in context is all you get; a prompt needing research is the receiving agent's job, not yours.
- Never verify the target command exists. An unrecognized name lands on the clipboard as typed and the receiving agent reports it.
- The stash is plain text and lives under `~/.claude` only — no markdown, no doc artifact, and nothing written into the repository you happen to be in. The ring is five deep: `cp-last.txt` plus `cp-last.1.txt` through `cp-last.4.txt`, the oldest dropped on each copy.
- `--again` is a restore and nothing else: no compose step, no target command, no reads, no enrichment, no tokens spent on the text it puts back. A missing stash file is reported plainly — never copied as an empty clipboard.
- If the arguments are too vague to compose, ask one focused question instead of guessing — no clipboard write.
- Outside the T3 thread path in step 3, the whole reply is `Done!` followed by the slot the copy is in — `Done! 0` — then at most one short line naming the direction taken (what you resolved, assumed, or preserved verbatim). Nothing else — no preamble, no composed command, no next steps. The slot is what reaches that copy again without recomposing it: `/my-command:cp --again 0` puts that entry back, and every later copy shifts it one slot older. Take the number from the verb's own report on both paths — a compose names the slot it wrote, a `--again` run the slot it read — never from a guess. The one reply that carries no slot is a `--again` against an empty slot: nothing was copied, so there is no entry to name and the reply is that failure alone. <!-- include: shared/text-only-turn.md -->Deliver that report in this run's **closing turn** — the terminal step below — rather than alongside the tool call that precedes it.<!-- /include -->

## Close the run in a text-only turn

<!-- include-block: shared/closing-turn.md -->
**How a run ends depends on how it was invoked.** A message with text and zero tool calls ends the assistant's turn, and only such a message records an outcome.

- **Outermost** (the user typed this command) **and subagent** (dispatched with the `Agent` tool): close in a text-only turn. Make the last tool call, let it return, then reply with text alone.
- **Nested inline** (another command invoked this one with the `Skill` tool): this run hands back without spending a text-only turn. Write the report and the marker as text in the same message as the parent's next tool call. A text-only turn here would strand the parent's remaining steps.

In every case:

- **Anchor the ending before the first tool call.** Add "close the run in a text-only turn" (nested: "hand back to the invoking command in its next turn") to the todo list as its own last item. Mark it done in the same turn as the last real work, never in a tool call of its own.
- Every exit goes through this step: shipped, nothing to do, a gate failing, blocked, refused, or waiting for my answer. A run that stopped early says where it stopped and what is on the branch, and names `/my-command:revive <thread id>` when the thread id is known.
- The first line states the outcome on its own. Detail follows.
- The last line, alone and written exactly once, is `RETURN /<command>`: the name this run was invoked under, with any namespace prefix.
- My messages, and recap prompts or system notices after a compaction, get a text-only reply before any more tool calls. A compaction boundary is a checkpoint, not an ending: say where the run stands, and restore the anchor if it was lost.
- After a `SendMessage` or `Agent` call returns, close in a message of your own. Their output is not this turn.
<!-- /include-block -->
