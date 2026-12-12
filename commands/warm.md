---
description: Register this session with the claude proxy's cache-warming endpoint, armed by this run's own closing reply
argument-hint: "[--TTL <hours>]"
allowed-tools: Bash(curl:*)
---

Register this Claude Code session with the claude proxy's cache-warming control endpoint, so that a resume after a break can reuse a warm prompt cache instead of paying to rebuild one. The whole command is a single HTTP request. It reads no files and keeps no state, and it takes one optional argument: `--TTL <hours>`, how long to hold the cache open for. The registration is scoped to this session and expires on its own, so an ordinary run leaves nothing to undo — but it can be released early when the user asks, and the Notes say how.

Your input is the text in the `<command-args>` block above: an optional `--TTL <hours>` and nothing else.

<!-- include-block: shared/step-marker.md -->
**Open the first message of each step with `STEP <n>/<N>`.** Copy `<n>` from the `## Step` heading as written (`1.5` stays `1.5`, and `0` stays `0`). `<N>` is the number of `## Step` headings in this command. A command with no `## Step` headings writes no marker.
Every step you enter gets its marker, a fractional one such as `2.5` included. Write it once per entry, including a re-entry after a correction, and still name the step in prose.
<!-- /include-block -->

## Steps

1. **Decide the body from the invocation, before sending anything.** `--TTL <hours>` is the only argument, and the number after it is the window to hold this session's cache open for. **Absent the flag, send no `hours` key at all** — the proxy has its own default and applying it is its job, so inventing a number here silently overrides an operator's setting with a guess.

2. **Send exactly one request.** With no `--TTL`, run this and nothing else:

   ```bash
   curl -s -XPOST http://127.0.0.1:${CLAUDE_PROXY_PORT:-8787}/__warm \
     -d "{\"sessionId\":\"$CLAUDE_CODE_SESSION_ID\"}"
   ```

   With `--TTL 12`, add `hours` and send that instead — one request either way, never both:

   ```bash
   curl -s -XPOST http://127.0.0.1:${CLAUDE_PROXY_PORT:-8787}/__warm \
     -d "{\"sessionId\":\"$CLAUDE_CODE_SESSION_ID\",\"hours\":12}"
   ```

   Write the number the invocation gave, literally, in place of `12`. Both variables are read from the environment by the shell, so pass the rest of the line through unchanged: `CLAUDE_CODE_SESSION_ID` is set by Claude Code, and `CLAUDE_PROXY_PORT` falls back to `8787`, which is the proxy's own default. Never substitute a literal port or paste a session id in place of either.

3. **Report the registration as armed by this run's own reply, with no further message needed.** The response says `"state":"pending"` because nothing has matched the registration at the instant the proxy answers. The match is the very next request this session sends: the one that carries this curl's output back to the model, which is the turn this run closes in. Claude Code sends it through the proxy as soon as the curl returns, under this session's id, and the proxy arms the registration once the upstream answers that request with a 2xx. So the closing turn is the matching request, by construction, and the user does not have to send another message. Report that: the registration is made, this reply arms it, and how long it holds.

   **Never tell the user to send another message to arm it, and never report the registration as waiting on one.** That wording is what made people stay at the keyboard for a step that had already happened. The proxy still drops a registration that nothing matches within 2 minutes, but in this command that happens only when the closing request itself fails upstream or the session's traffic does not pass through this proxy at all. Neither is something to warn about on a success.

   **State the granted window as the response's `hours` says it, in hours, and leave it there.** The body carries `requestedHours` beside it, and the two agree — the proxy grants what it is asked for — so there is no ceiling to mention and nothing was clamped. Say what the registration is good for; do not narrate the arithmetic behind it.

   **Never write "session kept warm", "cache warmed", or any other wording that reports the cache as already held.** Arming schedules pings; the first one fires near the end of the cache's own TTL, so nothing has been kept warm yet when this run ends. Where the response body says something more specific, quote it; otherwise the three facts above are the whole report.

4. **Treat a `400` as a bad `--TTL`, and do not send a second request.** The proxy rejects a TTL that is not a positive number, so a `400` means the invocation asked for one — zero, a negative, or something that is not a number at all. Report it as a usage error, quote what the proxy said, and stop. Re-sending it unchanged fails identically, and re-sending it with a number nobody asked for registers a window the user did not choose.

5. **Treat a refused connection as "the proxy is not running."** Say that in one line and stop. Do not retry, do not loop, do not wait and try again, and do not reach for another port — nothing about a refused connection changes on a second attempt, and the fallback port is already in the command. Carry on with whatever else the run was doing: registration is an optimization, so its absence costs speed and breaks nothing.

## Notes

- **Register when you are actually stepping away, rather than at session start.** The campaign that built this endpoint measured how often a session registered up front is ever resumed and found the rate below break-even: most such registrations expire unused. Reached as a `/my-command:task --add` entry it fires at the start of a run anyway, which one request is cheap enough to justify; invoked by hand, invoke it on the way out the door.
- **One request is the entire behaviour.** No repository reading, no state file, no follow-up poll to see whether it armed, and no second call to confirm the first. The closing turn already does the arming, so a check sent before it could only report a state the next request is about to change.
- **The run must end with a model request, and it always does.** The arming depends on one request reaching the proxy after the curl returns. An outermost run's text-only close is that request. A run nested in another command's pipeline hands back beside the parent's next tool call, and that request is also from this session, so it arms the registration the same way. Neither case needs anything extra from the user.
- **A longer `--TTL` is not free.** An armed registration pings until its deadline whether or not anyone comes back, so the window is a bet on being resumed. Pass the flag when the user names how long they are stepping away for; otherwise let the proxy's default stand.
- **The registration ends by itself, and it can also be ended early.** Its deadline is the ordinary ending, and the proxy's state is in memory only, so restarting the proxy clears every registration too — which is why a run that registers has no teardown step of its own. But early release exists and is a real option: the claude-proxy dashboard lists the live registrations and releases any of them, and the same endpoint takes a `DELETE`:

  ```bash
  curl -s -XDELETE http://127.0.0.1:${CLAUDE_PROXY_PORT:-8787}/__warm \
    -d "{\"sessionId\":\"$CLAUDE_CODE_SESSION_ID\"}"
  ```

  It answers `{"ok":true,"sessionId":"…","released":true}`. Do this only when asked; registering and then immediately releasing wastes the registration.

  Worth telling the user once, because it is the cheaper path and they may not know it: **the same `DELETE` run from any other shell costs no tokens at all.** Asking an agent to release a registration replays this session's whole prompt to send an 80-byte request, which spends the thing the registration exists to save. `GET /__warm` lists the live entries, so a session id is recoverable from outside without this session's environment.
- **Closing the session does not stop it.** From inside the proxy an abandoned session and a long away-stretch are the same thing — silence is the only signal it has — so an armed registration keeps pinging until its deadline whatever happens to the window it was made from. That is the waste the guidance above is about, and the `DELETE` is how to avoid paying it when the user is finished rather than stepping away.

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
