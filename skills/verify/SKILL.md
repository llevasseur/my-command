---
name: verify
description: Close the loop on a branch by running the repository's own application, exercising the change inside it, repairing what comes back, and re-checking until the verdict is green or the rounds run out.
---

# Verify

Parse `--rounds <n>`, `--no-verify`, and `--smoke`. Anything else is the intent — what the change
was supposed to do. `--rounds` defaults to 12 and must exceed 10; refuse a smaller value rather
than clamping it. `--no-verify` reports `skipped` and changes nothing.

1. Resolve the branch, its base, and its changed files through the repository helper. With no
   intent given, infer it from the branch diff, the branch name, and the pull request body, and
   state in the report that it was inferred and from what. No work on the branch reports
   `skipped`.
2. Read the run contract: the repository's bootstrap script invoked with
   `--print-verify-contract`, which prints boot command, health probe URL, seeded login, and a
   map of source globs to routes, and optionally an `api` object naming the repository's own API
   suite command, its HTML report directory, and journal URLs. No script, no flag, or unparsable output falls through to
   detection — a dev, start, or preview script, and the real bound port taken from the startup
   log. A changed HTML page that no route glob matches is served rather than skipped, because
   people open it in a browser: the repository helper's static mode,
   `my-command-tools app start --static <file>` once per page, serves the deepest directory that
   holds them, read-only on an ephemeral loopback port, and prints one URL per page. It needs no
   contract and no repository configuration, and runs beside a booted application. Nothing to
   boot and no changed page, or a diff matching no route, changing no page and serving nothing,
   reports `skipped`.
3. Boot the application through the repository helper, which selects an ephemeral port, waits on
   the health probe, and records the process id, when the diff reaches what it serves; a diff of
   static pages alone boots nothing but the static server. Never start a server by hand. An unhealthy boot
   is read from the log it names, repaired, and retried; that costs a round.
4. Before any browser starts, sweep the stale browser daemons through the repository helper. It
   closes the ones older than an hour whose session name matches this repository's own scheme and
   leaves every other session alone, so a round that died before its own teardown is cleaned up by
   the next run rather than by nobody. Then read that round's session name from the same helper —
   it is derived from the branch and the round number, so a later sweep recognises it — and spawn
   the verification agent once, handing it the intent, the changed files, the contract or
   the detected boot, the static page URLs as routes to open, the screenshot directory (asking
   the screenshot helper's `dir` action for it when no worktree reported one), that session name with its closing command, and the round ceiling. When
   the screenshot helper reports a baseline — the newest earlier run's shots — hand it over too,
   stated as for comparison only: the agent describes what changed in its observation lines,
   never copies a baseline image into this run's screenshot directory or records one, and
   captures a before/after pair in this run, the before on the base branch, or omits it. Each
   later round carries its own name, and the agent closes the session it opened, by that exact
   name, before it replies, on every ending including the failed ones. Continue the same agent with a message each later
   round, so the boot, the driver, and its repository context are paid for once. It replies with
   one of four flat verdicts — green, red, unverified, skipped — the driver tier it ran, an
   `exercised` line, and a path to its evidence. Read that path only on demand; never ask for
   logs in the reply.
   - On the browser tier the agent reads back every screenshot it saved that round, one line
     per file above its verdict, in three parts: the filename, a label naming what the shot
     is, and one sentence on what it proves against the intent. A shot with no evidential
     value says so in its sentence. It also lists what the round could not prove, one line
     each. Green on that tier is not reachable without the read-back, and an image
     contradicting the intent makes the verdict red whatever the assertions against the page
     said. A reply that carries screenshots and a browser tier but no such lines has not
     looked at its own evidence; ask for them rather than accepting the verdict.
   - On the HTTP tier the agent records every exchange it ran — method, URL, status, key
     headers, body, and each assertion with pass or fail — into an evidence HTML page in the
     screenshot directory, photographs it with the device's `playwright-cli`, and reads each
     image back the same way. With an `api` object in the contract it runs that suite instead of
     ad hoc requests and photographs its report and each journal URL. With no `playwright-cli`
     it records a gap and saves no image, and it never installs one. The static tier and rounds
     that saved no screenshots are unchanged, and the observations stay one line
     each — logs, markup, stack traces and image bytes are still never pasted into a reply.
5. Repair in this run's own context, which holds the intent; the agent never edits code. Green
   ends the loop. Unverified and skipped end it too — neither improves by repeating. Red is
   fixed, committed on this branch, and re-checked by messaging the same live agent against the
   same booted server. Stop at the ceiling and record the round count.
6. Stop the application through the repository helper on every path — green, red, skipped,
   refused, or stopped early — then record the loop's driver tier, verdict, and round count
   beside the screenshots through the same helper, passing it each screenshot's label and
   sentence exactly as the agent wrote them, each gap the agent named, and one failure entry
   per failure the loop hit, plus the directory the screenshots were saved in when it is not
   the run's screenshot directory, which the helper copies in before recording, and report the
   verdict, tier, round count,
   the `exercised` line or what stood in the way, whether the intent was given or inferred,
   whether the contract or detection was used, and the evidence path.
   - That record is what makes the screenshots publishable: the pull-request workflow publishes
     them when it says a browser tier took them, or says HTTP and carries a read-back for at
     least one image, captioned as rendered from recorded HTTP exchanges and not loaded in a
     browser, and publishes nothing without it; a screenshot
     recorded without its read-back is published as unlabelled. Record every
     ending rather than only a green one, and name the tier actually run. Claiming a browser
     for a round that only probed over HTTP puts unexercised images in front of a reviewer as
     though a browser had loaded them, which is the one failure the record exists to prevent.
   - Each failure is recorded on its own, as the gate that failed and its message in one line,
     whether the loop went on to fix it or left it standing. The helper derives an identifier
     from those two parts and stores the failure with its provenance unset, because a round
     knows a gate went red and does not know whether this branch caused it. Report every
     identifier: it is what a later resolution names. When the answer is established — the fix
     cleared the failure, so the branch introduced it; the default branch was already red, so
     the failure predates it — write it back through the same helper's resolve action, naming
     the identifier, the provenance, and why. Never guess a provenance at record time, and
     never route the question to a classifier: with both log tails in hand the comparison is a
     function.

Green means the intent is demonstrably true in the running application. A boot that succeeded, a
build that compiled, and a log without errors are none of them green. An agent that cannot name
the route, the interaction, and the observed result reports `unverified` instead.

The verdict is advisory. It opens no pull request, blocks no merge, and fails no build; a red
result is information for whoever reads it. That is deliberate: a check that can block shipping
becomes a check people switch off.

A browser session is a persistent daemon owning a tree of about ten processes; it outlives the
agent that started it and reparents to the init process, so an unclosed one is a leak measured in
gigabytes and CPU-hours. Closing it is the round's own job and sweeping what an abandoned round
left is the next run's, and neither half ever closes every session on the device — that would
take a browser a person is driving.

Never install a browser or any other dependency to raise the driver tier — a repository without
one has not opted in. The seeded login is used only against a localhost URL this run itself
booted; any other host means withholding the credentials and reporting `unverified`. Persisted
browser specification files are out of scope; the agent's evidence is scratch and ships with
nothing.

## Closing turn

Close the run in a text-only turn: one final message carrying text and zero tool
calls, sent after the last tool call returns rather than alongside it. A run's
outcome is recorded only from a message with no tool call in it, so ending on one
— or bundling the report into one — records no outcome at all. Every ending owes
that turn, including one that stops early, is blocked or refused, or hands work
back to an invoking workflow.

Which turn that is depends on how this run was invoked, and there are exactly
three cases. Invoked directly by the user, this is the outermost run and it
closes in a text-only turn as above. Invoked inline by another command in the
same session, as a step of that invoker's own pipeline, it hands back without
spending a text-only turn: the report and the return marker go out as text in
the same message that carries the invoker's next tool call, so the turn
continues into the invoker's next step instead of returning control to the user.
A text-only turn there ends the whole assistant turn and strands every step the
invoker still owes, which is how a live pipeline comes to read as abandoned.
Dispatched as a subagent, it closes in its own text-only turn like an outermost
run, because its final message is a report to the parent session rather than a
turn in the parent's conversation. The return marker is written exactly once in
all three cases, alone on the last line of the message that hands control back —
never weakened, deferred to a later message, or dropped because the turn
continues.

Anchor that turn before the first tool call: put "close the run in a text-only
turn" in the todo list as its own final item, because the todo list is live
session state that a compaction carries forward and this prompt is not. Resolve it in the same tool-call turn as the run's last piece of real work,
so the list is already clean when that turn returns and the only thing left
to do is speak. Never leave marking it as a call of its own after the work
ends: a run whose last scheduled action is a bookkeeping tool call ends on
that call — the mark lands every time, and the message meant to follow it
never arrives. A
compaction boundary is a checkpoint, not an ending — a recap prompt, a
background-task notification, or a session-continuation preamble each mean the
run is still owed its turn, so answer in text alone, say where the run stands,
and restore the todo item if it did not survive. Each side of a boundary
records its own standing, because a run split across two transcripts is two
runs to the record. Every message from the
user opens a task in the same transcript, and only a reply carrying text
and no tool call closes it, so answer a mid-run question, correction, or
recap in text before returning to tool calls. A reply to another session is
not that turn either: SendMessage is a tool call, so send the reply, let it
return, then close in text alone.
