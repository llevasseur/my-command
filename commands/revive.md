---
description: Resume an interrupted Claude Code session from its recorded transcript — find where it stopped, finish only what's outstanding, and carry the original workflow to its documented end
argument-hint: "[--dry-run|-n] [--source proxy|cli|<path>] <session-id> [extra context]"
---

Pick up a session that stopped mid-flight — cleared, compacted away, killed, or abandoned — with its work left half-applied on a branch somewhere.

Your input is the text in the `<command-args>` block above. Parse leading flags off the front; the first bare token is the **session id**, and anything after it is optional extra context that steers the resumption (it never overrides what the transcript and repo state show).

**The transcript tells you intent; the repo tells you state.** Every claim about what is left to do gets re-derived from the working tree, never taken from the transcript on faith.

<!-- include: shared/closing-turn-anchor.md -->**Before the first tool call, anchor the way this run ends.** Put "close the run in a text-only turn" in the harness todo/task list as its own final item — worded on its own, never folded into the work it follows. The todo list is live session state that a compaction carries forward; this prompt is not, so once this run is summarized that item is the only surviving record that an outcome is still owed. **A run another command invoked inline with the `Skill` tool anchors its handback instead**, worded as "hand back to the invoking command in its next turn": a nested run that spends a text-only turn ends the whole assistant turn and strands every step its parent still owes, so the item it carries must not tell it to. A run the user invoked directly, and one dispatched as a subagent, both anchor the text-only close. **Resolve the item in the same tool-call turn as the run's last piece of real work** — the teardown, the final `verify`, the closing `gh` call — so the anchor is already marked completed when that turn returns and the only thing left for the run to do is speak. **Never leave marking it as a call of its own after the work ends.** A run whose last scheduled action is a bookkeeping tool call ends on that call: the mark lands, the message that was meant to follow it does not, and the run records no outcome — the exact failure this anchor exists to prevent, arriving through the anchor itself. Compose the closing message against a task list that is already clean, and if the anchor somehow survives the work, close it alongside whatever you are already calling rather than scheduling a turn for it — a still-open anchor is never a reason to end the run on a tool call.<!-- /include -->

<!-- include-block: shared/step-marker.md -->
### Mark each step as you enter it

**Open every step with its marker, on the first line of the message that enters it:** the word `STEP` in capitals, the number written in the `## Step …` heading you are entering, a slash, and how many `## Step …` headings this command declares — `STEP <n>/<N>`. The marker states the step outright, so the record of this run anchors it exactly instead of inferring it from the words around it.

- **Take `<n>` from the heading, not from a count of the steps you have finished.** `## Step 1.5 — …` writes `1.5` and keeps the fraction. A command whose headings start at `## Step 0 — …` writes `0` for its first step. `<N>` is the number of `## Step …` headings in this command, counting a `Step 0` and a `Step 1.5` like any other.
- **A command with no `## Step …` headings has no marker to write.** A single `## Steps` list declares nothing to anchor against, so open those runs in prose alone.
- **Write the marker on entry, once.** Continuing inside a step you already opened writes nothing. Re-entering a step after a correction writes it again, because that is an entry.
- **Keep naming the step in prose as well.** The prose is the only reading for any message the marker is missing from (ADR 0024). Dropping it to save a line costs the fallback and buys nothing.
<!-- /include-block -->

<!-- include-block: shared/t3-host.md -->
### Running inside T3 Code

**This section applies only when this session can call `mcp__t3-code__*` tools**, which means the agent is hosted by the T3 Code app. With no such tool, skip it: every other step runs exactly as written. T3 runs the same harness and adds tools to it, so the rest of this command still holds. The rules below change only the steps where T3 has a better mechanism. Load a T3 tool with `ToolSearch` (`select:<name>`) before its first call.

- **Who you are decides which rules apply.** Call `t3_worktree_status` once, early. It answers for the *thread*, so it holds for the run the user typed into a T3 thread and for every command that run invokes inline with the `Skill` tool, since they share its session. Below, "the thread's run" means those. A run dispatched with the `Agent` tool, and anything it invokes, is a subagent inside that thread: it uses none of the thread-level tools below (`t3_worktree_handoff`, `watch_pull_request`, `create_threads`) and follows the command as written. Linking a PR is the exception, because it names the thread and is harmless from anywhere.
- **Link every PR this run opens or updates.** Right after `my-command-tools pr` reports a `url`, call `link_pull_request` with that `url`. The verb publishes over REST, so T3 does not see the PR until it is linked, and the thread's PR panel stays empty without it. A run that touches several PRs calls `link_pull_requests` once with all of them.
- **Wait on a PR with `watch_pull_request`, then end the turn.** The thread's run, where it would otherwise block on `gh pr checks --watch`, or on `Monitor`, calls `watch_pull_request` (`until: "checks"` to hand the PR back, `until: "merged"` when this run merges it), and ends its turn with a line saying what it is waiting for. T3 wakes the thread on failed checks, passed required checks, new reviews, and conflicts. Treat that wake as the wait returning and continue from the same step. Do not call `watch_pull_request` again on a wake, and call `unwatch_pull_request` before the run's closing turn. A subagent cannot be woken, so it keeps `gh pr checks --watch`.
- **Dispatch stays on the `Agent` tool.** A wave of `Agent` calls issued together in one turn is a foreground wait, which T3 accepts for same-provider children. `subagent_type` is also what carries each definition's tool boundary and model tier. Use `delegate_task` only when the user asks for a unit on a different provider, or asks for a unit to run in the background. Then pass `isolation: "worktree"` and restate the definition's role in the task, since a delegated child loads no definition.
- **Worktrees: T3's by default, MyCommand's with `--mc-worktree`.** T3's diff panel, PR panel and terminal follow the thread's own worktree. A checkout made by `my-command-tools worktree begin` is invisible to them, and T3 cannot move an existing thread into one: `t3_worktree_handoff` refuses a branch that is already checked out. So the thread's run takes T3's worktree when it needs a fresh one:
  - **The thread is already in one** (`attached: true`), and this run would cut a new branch or works on the branch that worktree holds: that worktree is this run's working root. Do not cut another. Run `my-command-tools worktree begin --branch <its branch> --existing --adopt --bootstrap`, which creates nothing and reports the same `path`, `shotsDir` and bootstrap result a fresh worktree would. T3 owns this checkout, so teardown leaves it in place and the report says so.
  - **The thread is not in one** (`attached: false`) and the command would cut a *new* branch into a worktree: as the last call of this turn, call `t3_worktree_handoff` with the branch name the command would have used, `startFromOrigin: true` (or `baseRef: <base>` with `startFromOrigin: false` for a stacked base), and a `continuationPrompt` holding the invocation the user typed, the outermost command with its flags and criteria, so a nested `/my-command:task` resumes inside the `/my-command:god` or `/my-command:dev` that called it. The thread resumes inside the new worktree and takes the bullet above. Do no work before the handoff that the next turn would need, because the live session ends there.
  - **An existing branch** (`/my-command:fb --target`, `/my-command:review`, `/my-command:revive`, `--existing`) cannot take a handoff, which only ever cuts a new branch. Check it out with MyCommand's flow below.
  - **`--mc-worktree`**, or any subagent run, keeps MyCommand's flow unchanged: `worktree begin`, work by absolute path, `worktree end`. Say in the report that T3's diff panel does not show that checkout. To give it a thread of its own, `t3_thread_launch` with `workspaceStrategy: {type: "existing_worktree", worktreePath: <path>}` binds a new thread to it.
- **Keep the closing-turn rules.** A turn that ends on `t3_worktree_handoff` or `watch_pull_request` is a pause, not this run's close. Its text says where the run stands and what wakes it, and it writes no `RETURN` marker. The run closes once, in the turn that finishes the work.
<!-- /include-block -->

## Flags

- `--dry-run` / `-n` — report where the session stopped and what remains, and change nothing: no edits, no worktree created, no commit, no PR. Stop after Step 4.
- `--source proxy` — force the claude-proxy transcript store (the default; requires `CLAUDE_PROXY_STORE`, see Step 1).
- `--source cli` — force the Claude Code CLI transcript (`~/.claude/projects/<slug>/<uuid>.jsonl`).
- `--source <path>` — read that file directly as the transcript, whatever it is.
- Anything not a recognized flag is the session id, then extra context.

## Step 1 — Resolve the id to a transcript

**Default to the claude-proxy store.** It is a purpose-built per-session digest and the source this command is designed around; the CLI's own JSONL is the fallback.

**The store's location is not hardcoded — it comes from the environment.**

- **`CLAUDE_PROXY_STORE` (required)** — the directory the proxy writes session transcripts into, holding `<id>.md` files directly. Read it from the environment (`printenv CLAUDE_PROXY_STORE`); never guess a path, never derive one from a repo checkout or a clone location.
- **`CLAUDE_PROXY_ARCHIVE` (optional)** — the root that relocated older transcripts live under, typically one subdirectory per day. Read it in a call of its own as `printenv CLAUDE_PROXY_ARCHIVE || true`, never chained after the required variable: `printenv CLAUDE_PROXY_STORE; printenv CLAUDE_PROXY_ARCHIVE` exits on the second, so an unset optional variable reports the whole probe as failed. Search it recursively for `<id>.md`. When it is unset, skip the archive and say so; an id older than the live store's retention simply will not resolve.
- **If `CLAUDE_PROXY_STORE` is unset or does not point at an existing directory, stop.** Say the variable is unset (or its path is missing), that `--source proxy` cannot run without it, and that it must be exported in the shell environment — e.g. in `~/.zshrc`:

  ```sh
  export CLAUDE_PROXY_STORE="$HOME/path/to/claude-proxy/logs/sessions"
  export CLAUDE_PROXY_ARCHIVE="$HOME/path/to/archived/claude/logs"   # optional
  ```

  Do not search for the store yourself, and do not fall back to the CLI store silently. `--source cli` and `--source <path>` still work without the variable — offer them.

1. **Read the id's shape** — it tells you which store to look in:
   - **16 hex characters** (e.g. `59da5fc97e6b9465`) — a proxy **thread id**. The proxy derives it as `sha256(sessionId + "\n" + first-user-text).slice(0, 16)`, so it identifies one *conversation root*, not one CLI session.
   - **A 36-character UUID** — a Claude Code **session id**. Look for the CLI transcript, and also map it into the proxy store (step 3 below).
2. **Search the proxy store, live first, then the archive:**
   - Live: `$CLAUDE_PROXY_STORE/<id>.md`
   - Archive: `$CLAUDE_PROXY_ARCHIVE/**/<id>.md` — the proxy's retention moves older days out of the live store, so a session more than a day old will only be there. Glob across the archive rather than guessing a day.
   - A `<id>.state.json` sits beside each transcript; it is the writer's append bookkeeping (`count`, `started`), not content. Ignore it.
3. **Cross-walk the two stores when needed.** A proxy transcript's header carries `- session: <uuid>` — the CLI session id. So:
   - id → CLI transcript: read that header, then find `~/.claude/projects/*/<uuid>.jsonl`.
   - UUID → proxy transcript: grep the store for that uuid (`grep -l "session: <uuid>" "$CLAUDE_PROXY_STORE"/*.md`, then the archive).
   - **Quote any argument holding `*` or `?` that grep — not the shell — should expand** (`grep -rl --include='*.md' …`, `'$CLAUDE_PROXY_ARCHIVE/**/<id>.md'`). The shell is zsh: an unquoted glob matching nothing aborts the whole command with `no matches found`, so a store with no hit reads as a tooling error rather than a miss.
   - **One session can have several thread ids.** Subagents run under the parent's session id with their own conversation root, so the proxy writes each as its own transcript. If the id resolves to a subagent's transcript, the sibling transcripts sharing that `- session:` uuid are the rest of the run — find them before concluding what the session was doing.
4. **Report the file you resolved and which store it came from**, before reading further.
5. **If nothing resolves**, say so plainly: the id, the exact paths and globs you searched, and that no transcript exists for it. Do not substitute a different session that looks similar, and do not proceed on the id alone. Stop.
6. **If the id is the session you are running in right now**, say so — a live session's transcript is still being appended and there is nothing interrupted to revive. Stop unless the extra context makes clear I meant something else.

## Step 2 — Read the transcript and reconstruct what it was doing

<!-- include-block: shared/batched-discovery.md -->
### Discovery runs as one batched pass

This is a step of the workflow, not a habit to recall. Run it whenever a phase of this command has to look at more than one file.

1. **Enumerate every path, pattern, and probe, then send them as parallel calls in one turn.** Read each file once, and pass every path to a single `git diff <base>...HEAD -- <path> <path> …`. `PreToolUse` gates refuse the serial, re-read, and per-item shapes and explain why when they do.
2. **Re-establish the read-before-write precondition after a compaction.** `Edit` and `Write` reject a file this *session* has not read. Inherited context, a continuation summary, and shell output do not satisfy that precondition, even though the summary reads as though they do. So after any compaction boundary, session continuation, or hand-off into this command, treat the precondition as unmet: enumerate the files the next edit pass will write, `Read` them in one batch (a targeted `offset`/`limit` slice counts), and edit only once that batch returns. Re-running the rejected `Edit` cannot clear the error — the batched `Read` is the fix, and doing it for the whole pass at once is what stops the same rejection repeating file after file.
<!-- /include-block -->

A proxy transcript is a **lossy digest, not a replay log**. Its shape:

```
# Session <threadId>
- model: … / - session: <uuid> / - started: <ISO> / - title: … / - subtitle: <first prompt>

## Task: <a user prompt>
- decided: <assistant reasoning before a tool call, truncated>
- Bash(command=…)            ← tool calls, arguments truncated
- ✗ <errored tool result>
- done: <outcome>
```

Reasoning lines and tool arguments are cut off mid-string: reconstruct *intent and sequence*, never replay verbatim. Extract:

1. **The subtitle and the `## Task:` headings** — the original ask, in the human's words.
2. **The workflow that was running.** These sessions are usually inside a slash-command pipeline, often nested (`/my-command:docs` handing off to `/my-command:task`). A `Skill(skill=…)` line names it. **Open that command's own file** (`~/.claude/commands/<name>.md`, or this repo's `src/commands/`) and read its steps — that document, not your guess, defines what "finished" means for this run.
3. **Where it stopped.** The transcript simply *ending* is the interruption signal — no `done:` on the final task, a `- decided:` line describing an action with no tool calls after it, a series of edits that stops partway. Name the last thing it did and the step it was inside.
4. **Decisions the human already made.** An `AskUserQuestion()` line followed by a `- decided:` line summarizing the answers means those choices are settled. Honor them; never re-litigate them or quietly pick differently.
5. **`- ✗` lines** — errors it hit. Some were handled in the next step; some are the reason it stopped.

Report a short reconstruction: the ask, the workflow, the human's decisions, and the last completed step.

## Step 3 — Recover the workspace

Resume **where the work already lives**. Starting a fresh branch off `main` would abandon it.

1. Take the `- session: <uuid>` from the transcript header and read the CLI transcript for that session (`~/.claude/projects/*/<uuid>.jsonl`). Every line carries `cwd` and `gitBranch` — that is the directory and branch the run was in. The project directory name is a slugified path, so it independently confirms the location.
2. **If that directory still exists**, work there. It is usually a worktree under `.claude/worktrees/`; treat it as the only writable root for this run.
3. **If it's gone but the branch survives** (locally or on `origin`), recreate a worktree checking out that **existing** branch — `my-command-tools worktree begin --branch <branch> --existing --bootstrap` — and `EnterWorktree` at the `path` it reports. `--existing` is load-bearing: without it the verb creates a new branch, which is exactly the "branch fresh off `main`" mistake that abandons the interrupted work. <!-- include: shared/enter-worktree.md -->**The `path` `worktree begin` printed is this run's working root: resolve every read, edit, commit and `--cwd` under it as an absolute path, whether or not the session itself ever moves.** That is the documented mode rather than a recovery from something refused. **`EnterWorktree` only moves the session, and only a run you invoked directly, in the repo this session started in, has any reason to call it.** A run dispatched with the `Agent` tool starts with its cwd already *at* a repository root, where the tool refuses — "the current working directory … is the repository root" — so a dispatched run does not call it at all and works by absolute path from its first call (ADR 0023). Where it is called, the form is `EnterWorktree({path: "<absolute path>"})` with the path copied byte for byte from the `path` field — never `name`, which asks for a *new* worktree and is refused for a session that already made one another way, and never a relative or reassembled path, which is not in `git worktree list`. **Decide teardown with entry, because it is not `ExitWorktree({action: "remove"})`:** a worktree `my-command-tools worktree begin` created is not the session tool's to remove, so step out with `ExitWorktree({action: "keep"})` and then run `my-command-tools worktree end --branch <branch>` from outside the path.<!-- /include -->
4. **If the branch is gone too**, check whether the work landed (`git log --oneline --all --grep`, an open or merged PR via `gh pr list --state all`). Report what you find and stop rather than reconstructing the changes from the transcript.
5. If the transcript's run was never in a worktree at all (`--here`-style, on a normal branch), just confirm that branch is still checked out and work there.

## Step 4 — Reconcile the transcript against reality

Do this **before** any new work, and trust the repo over the transcript every time.

1. `my-command-tools state` in the recovered workspace — `changes`, `diffStat`, and `commits` in one call. Steps can have landed after the last transcript line was written, and the tree may have moved on since.
2. Run the repo's **own** gates — `my-command-tools verify` discovers and runs them, including any bespoke `check:*` invariants. They report the current truth in executable form and often name the exact leftover; a failing gate comes back with a bounded log. Also read whatever `AGENTS.md`/`CLAUDE.md` names, in case the repo has a gate that isn't a package script.
3. Build the outstanding list by **subtracting what's already done** from what the workflow requires. The leftovers that actually show up here:
   - a **generated artifact** never regenerated after its source changed (an index, a build copy, a lockfile);
   - a **series of edits applied partway** — the first three files done, the rest untouched;
   - a **verification step never run**, so nothing confirmed the work;
   - the **wrapping workflow's tail** — the commit, the cleanup, the PR — never reached.
4. Report the outstanding list, each item with the evidence that says it's outstanding.
5. **`--dry-run` / `-n` stops here**, having reported where the session stopped and what remains.

## Step 5 — Finish only what's outstanding

1. Work the outstanding list. **Do not re-run completed work** — no re-auditing files the run already verified, no rewriting edits that already landed.
2. **Verify every claim against source you read in this session.** The transcript's `- decided:` lines are truncated summaries of someone else's reading; a claim that mattered enough to record is worth re-checking before you build on it. Where the transcript and the code disagree, the code wins and you say so.
3. Follow the repo's conventions and the interrupted workflow's own rules (a docs-only run stays docs-only; a command with a checklist gets the whole checklist).
4. If a genuinely ambiguous fork appears — the transcript shows a decision pending and neither the repo nor my extra context settles it — ask me **one** focused question. Don't invent the answer, and don't stall on everything else while you wait: do the independent work first.

## Step 6 — Carry the original workflow to its end

Finishing the edits is not finishing the run. Go back to the workflow you identified in Step 2 and complete **its** documented ending — read that command's file again rather than assuming.

- A run wrapped in `/my-command:task` (which is most of them, including everything `/my-command:docs`, `/my-command:fb`, and `/my-command:review` delegate) ends at a **PR**: commit the work on the branch, run `/my-command:clean`, then `/my-command:pr`, then tear the worktree down. Teardown is yours, not `/my-command:pr`'s — `/my-command:pr` skips any worktree its session didn't create, and a worktree you re-entered via `EnterWorktree({path})` in Step 4 is one `ExitWorktree` refuses to remove, so step out with `action: "keep"` and finish with `my-command-tools worktree end --branch <branch>`. `/my-command:task`'s standing permission to commit on that branch carries over — you are completing its run, not starting a new one.
- A run that was never inside `/my-command:task` ends wherever its own instructions say. If that is just "report", report.
- Do **not** wrap the resumption in a new `/my-command:task` invocation: the branch and workspace already exist, and a nested run would create a second worktree for work that is already checked out.

Report at the end: which transcript and store you used, where the session stopped, what you finished, what you deliberately left alone, and the PR number/URL if the workflow ended at one. <!-- include: shared/text-only-turn.md -->Deliver that report in this run's **closing turn** — the terminal step below — rather than alongside the tool call that precedes it.<!-- /include --> A run that ends on a tool call records no `done:` and reads as interrupted to the next `/my-command:revive`.

## Notes

- **Never fabricate intent.** What the session "meant to do next" is bounded by the transcript plus the current repo state. If they don't support a step, say the transcript doesn't reach that far instead of inventing it.
- **The human's mid-run decisions stand.** Answers recorded in the transcript are settled input, not a starting point for renegotiation.
- **Report a miss plainly.** No transcript, a dead branch, a session still running, work already merged — each is a real answer. Say which, with what you checked, and stop.
- The store is device-local and on a retention window: an id that resolved yesterday may not resolve today. That's the store's lifecycle, not a bug to work around.
- A transcript can be long. Read the header and task headings first, then the tail where it stopped; pull the middle only when you need a specific decision — pass numeric `offset` and `limit` values, never strings, for a targeted slice instead of the whole file.
- Reconstructing a run is exactly the enumerable sweep Step 2's batched-discovery step governs — the transcript, the sibling transcripts, and the files it touched go out in one turn.

## Close the run in a text-only turn

<!-- include-block: shared/closing-turn.md -->
**Every run states its outcome on the way out, and *how* it states it depends on how this run was invoked.** One mechanic decides all three cases: in Claude Code an assistant message carrying text and **zero tool calls** ends the assistant's turn and hands control back to the user. That is what records a run's outcome — and it is also what strands a parent pipeline when a nested run spends one, because the parent's remaining steps never get a turn to run in.

**Tell which of the three cases this run is in before composing anything, from how it was invoked:**

- **Outermost** — the user invoked this command directly, as the prompt this turn is answering. No other command run encloses it. It **closes in a text-only turn**.
- **Nested inline** — another command invoked this one with the `Skill` tool in this same session, as a step of its own pipeline, and that parent still has steps owed once this one returns. It **hands back without spending a text-only turn**.
- **Subagent** — this run was dispatched with the `Agent` tool (`--sub`, a delegated unit, any Agent-tool dispatch). It has its own conversation, and its final message is a report *to* the parent session rather than a turn *in* the parent's conversation, so nothing of the parent's is waiting behind it. It **closes in a text-only turn**, exactly like an outermost run.

**Outermost and subagent: close in a text-only turn. Never skipped, never delegated.** The run is over when this session sends **one message carrying text and zero tool calls** — not when the work lands. That is the mechanic, not a style preference: a run's outcome is recorded only from a message with no tool call in it, so a message carrying the report *and* a tool call is recorded as a decision mid-run, and a run whose last message is a tool call records no outcome at all. Make the last tool call, let it return, then reply with text alone.

**Nested inline: hand back without spending a text-only turn.** Emit the report and the return marker as **text in the same assistant message that carries the parent's next tool call**, so the turn continues into the parent's next step instead of ending and returning control to the user. A nested run that closes in a text-only turn strands every step its parent still owes, including the next child, the teardown, and the parent's own outcome, so a live run reads as abandoned (ADR 0022). So do not compose a message of text alone here, and do not stop to let the parent speak: say what this run did, write the marker, and make the parent's next call in that same message. The parent's own closing turn is the one that records the outcome for both.

- **Every exit routes here, not just the shipped one.** Finished; nothing to do; a gate still failing; a step blocked, refused, or awaiting my answer; the request abandoned as wrong. The wording changes; which of the three cases applies does not. A run that stopped early says where it stopped and what is on the branch, and leaves `/my-command:revive <thread id>` as the recovery path when the proxy thread id is available. A nested run that stopped early still hands back in the parent's turn — it reports the stop as text beside the parent's next call, and the parent decides whether to carry on.
- **Say it in one self-contained line first**, then any detail. Someone who never saw the request should be able to read that line alone.
- **End the message with this run's return marker, alone on the last line, in all three cases:** the word `RETURN` in capitals, a space, then the name this run was invoked under, leading slash and all — `RETURN /<command>`, carrying whatever namespace prefix that invocation carried. Written **exactly once**, on the last line of the message that hands control back, whether that message is a text-only close or a nested handback riding the parent's next tool call. The marker is the only record of where a run handed control back, so it is never weakened, deferred to a later message, or dropped because the turn continues: without it a nested run's span runs on to the next nested invocation, or to the end of the transcript for the last one, and that run is charged with everything its host did after it returned. **A run that ends abnormally never reaches this step and writes no marker**, so its span still runs to the end of the transcript: the marker makes the normal exit exact and leaves the abnormal one exactly as it already was.
- **A compaction boundary is a checkpoint, not an ending.** A recap prompt ("The user stepped away and is coming back…"), a `[SYSTEM NOTIFICATION - NOT USER INPUT]` event, or a session-continuation preamble each mean the run is still owed its turn: answer that prompt in text alone, say where the run actually stands, and restore the anchor todo item if it did not survive. A session is likeliest to die just after a compaction, so that answer is often the only outcome the run ever records. **Each side of the boundary records its own standing**, because a run split across two transcripts is two runs to the record: one that carried a PR across a boundary and closed on neither side reads as two abandoned runs, not one shipped one.
- **Every prompt from me opens a task, and only a text-only reply closes it.** The transcript starts a new `## Task:` at each of my messages — a mid-run question, a correction, a recap prompt, a change of direction — and writes `- done:` only when a reply carries text and no tool call. So answer my message in text alone *before* returning to tool calls. That is true even inside a nested run: my message is addressed to the session, not to whichever command currently holds it. A run that reads the message and keeps working straight through leaves that task, and every task before it, with no outcome line. There is no `- done:` marker to type: that line is written for you from any text-only turn, and skipped entirely from a turn that carries a tool call.
- **A reply to another session is not this turn either.** `SendMessage` is a tool call, so a run whose whole job was answering another agent records no outcome when that reply is the last thing it sends. Send the reply, let it return, then close in text alone — even when the closing message says much what the reply already said.
- **A subagent's report is never the dispatching run's turn.** The outcome belongs to the session the run started in, so after an `Agent` call returns, close that run in a message of your own.
- **Resolve the anchor before the message is composed, never as a call after it.** Mark the anchor todo item completed in the same tool-call turn as the run's last piece of real work, so nothing is left scheduled when that turn returns and the run's next action is the message itself. A standalone final mark lands and the message never follows, so the run records no outcome (ADR 0022). Handing back with it still open reads as abandoned, so close it — alongside a call you were already making, never as a turn of its own.
- **Do not tack the report onto the tool call before it — in the two closing cases.** `ExitWorktree`, `worktree end`, `verify`, and a closing `gh` call are exactly the calls that sit at the end of an outermost or subagent run and swallow the outcome. The nested handback is the deliberate exception and the only one: there the report rides the parent's **next** call, which is what keeps the parent's turn alive.
<!-- /include-block -->
