---
name: warm
description: Register the current session with the claude proxy's cache-warming endpoint, armed by the run's own closing reply, without reporting the cache as already warm.
---

# Warm this session's prompt cache

Ask the claude proxy to hold this session's prompt cache open, so returning after
a break reuses a warm cache instead of paying to rebuild one. The workflow is a
single HTTP request made with the shell tool. It reads no files and writes no
state, and it takes one optional argument: `--TTL <hours>`, how long to hold the
cache open for. The registration is scoped to one session and expires by itself,
so an ordinary run leaves nothing undone — but it *can* be released early when
the user asks, and the last section before the closing turn says how.

## Resolve the session id first

The request body carries the id the harness assigns this session, exported into
the environment as `CLAUDE_CODE_SESSION_ID`. The proxy keys the registration on
it, so it is the one value that cannot be guessed or substituted.

Codex does not always export that variable. Check it before sending anything. If
it is empty, stop: report that this session has no id to register and that the
workflow did nothing. Never invent an id, reuse one from an earlier transcript,
or fall back to a process id — a registration under the wrong key is worse than
none, because it reports success while warming a session that does not exist.

## Send one request

With no `--TTL`, send the session id alone and let the proxy apply its own
default window:

```bash
curl -s -XPOST http://127.0.0.1:${CLAUDE_PROXY_PORT:-8787}/__warm \
  -d "{\"sessionId\":\"$CLAUDE_CODE_SESSION_ID\"}"
```

With `--TTL 12`, carry the number in an `hours` key and send that instead — one
request either way, never both:

```bash
curl -s -XPOST http://127.0.0.1:${CLAUDE_PROXY_PORT:-8787}/__warm \
  -d "{\"sessionId\":\"$CLAUDE_CODE_SESSION_ID\",\"hours\":12}"
```

Write the number the invocation gave, literally, in place of `12`. Never invent
one when the flag is absent: the proxy's default is the operator's setting, and a
guessed number overrides it silently. Hand the rest of the line to the shell
unchanged so it expands both variables. `CLAUDE_PROXY_PORT` falls back to `8787`,
the proxy's own default, so a literal port never belongs in the command.

A `400` means the requested TTL was not a positive number. Report it as a usage
error, quote what the proxy said, and stop — re-sending it unchanged fails the
same way, and re-sending it with a substituted number registers a window nobody
asked for.

## Report it as armed by this run's reply, never as warm

The response says `"state":"pending"` because nothing has matched the
registration yet when the proxy answers. The match is the next model request this
session sends: the one that returns the curl's output to the model, which is the
turn this run closes in. The proxy arms the registration once the upstream
answers that request with a 2xx. So the closing turn is the matching request and
the user does not need to send another message. Report three things: the
registration is made, this reply arms it, and how long it holds. Quote the
response body where it says something more specific.

Never tell the user to send another message to arm it. The proxy still discards
a registration nothing matches within 2 minutes, but here that happens only when
the closing request fails upstream, or when the session's model traffic does not
pass through this proxy at all. A session whose model requests go elsewhere
cannot arm a registration, so say so instead of reporting success.

State the granted window as the response's `hours` says it, in hours. The body
carries `requestedHours` beside it and the two agree — the proxy grants what it
is asked for — so no ceiling applies and nothing was clamped. Say what the
registration is good for rather than narrating the arithmetic behind it.

Never report "session kept warm", "cache warmed", or any phrasing that presents
the cache as already held. Arming schedules pings, and the first fires near the
end of the cache's own TTL, so nothing has been kept warm when this run ends.
Send no follow-up request to check whether it armed: the closing turn does the
arming, so a check sent before it reads a state that is about to change.

If the connection is refused, the proxy is not running. Say so in one line and
stop. Do not retry, do not poll, do not sleep and try again, and do not try a
different port — a refused connection returns the same answer on a second
attempt, and the fallback port is already in the command. Carry on with the rest
of the session: this is an optimization, so losing it costs speed and breaks
nothing.

## When to run it

Run it when actually stepping away, not reflexively at session start. The work
that produced this endpoint measured how often a session registered up front is
ever resumed and found the rate below break-even, so most such registrations
expire unused. Composed into another workflow it fires at the start of a run
regardless, which one request is cheap enough to justify; invoked directly,
invoke it on the way out.

## Releasing it early

The registration expires on its own at the deadline, and the proxy keeps its
state in memory only, so restarting the proxy clears every registration too.
Neither is needed in the ordinary case — but early release exists and is a real
option, so never tell the user a registration cannot be undone. The claude-proxy
dashboard lists the live registrations and releases any of them.

When the user asks to stop warming a session before then, send the same endpoint
a `DELETE`:

```bash
curl -s -XDELETE http://127.0.0.1:${CLAUDE_PROXY_PORT:-8787}/__warm \
  -d "{\"sessionId\":\"$CLAUDE_CODE_SESSION_ID\"}"
```

It answers `{"ok":true,"sessionId":"…","released":true}`. Send it only when
asked — registering and then releasing in the same run wastes the registration.

**Closing the session does not release it.** From inside the proxy an abandoned
session and a long away-stretch are indistinguishable, because silence is the
only signal it has, so an armed registration keeps pinging until its deadline
whatever became of the window it was made from. That is why this `DELETE` is
worth sending when the user is finished rather than stepping away.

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
