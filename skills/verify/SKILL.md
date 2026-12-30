---
name: verify
description: Close the loop on a branch by running the repository's own application, exercising the change inside it, repairing what comes back, and re-checking until the verdict is green or the rounds run out.
---

# Verify

Open each step with `STEP <n>/<N>` and its name, once per entry. Count the top-level numbered steps, including skipped ones in the denominator.

Parse `--rounds <n>`, `--no-verify`, and `--smoke`. Anything else is the intent — what the change
was supposed to do. `--rounds` defaults to 12 and must exceed 10; refuse a smaller value rather
than clamping it. `--no-verify` reports `skipped` and changes nothing.

## Agent models on Codex

This applies only on Codex, where this session can call `list_agent_models`. On any other host, skip it and spawn agents as the steps say.

Where a step says an agent runs on the newest model of a family, call `list_agent_models`, keep the models whose name contains that family, and take the highest version number, comparing its parts as numbers (6.10 is newer than 6.9). Set it as the `model` on a spawn that inherits no turns, so the brief carries everything the agent needs. If the family is not listed or the spawn refuses the model, spawn without a `model`, and the agent inherits this session's. An agent with no family named inherits it too. If no agent can be spawned at all, such as at the agent depth limit, do that job in this session. The final report names the model each agent ran on, and says which ones fell back, or ran in this session, and why.

## Steps

Include these requirements in every verifier brief and recheck. Use a fresh temporary directory **outside every checkout** as the working directory for all Playwright commands, including open and close. Keep .playwright-cli, traces, scripts, snapshots and logs there. Use absolute paths for inputs and shotsDir for evidence. Close the named session on every exit and remove only this round's scratch. Check git status for leftovers before the sweep. Never remove pre-existing files.

Always include every added or changed feature map file even if route matching misses it. Require an observed result for each step in order, or a `gap:` naming the file, step and reason. Missing coverage cannot earn green for affected criteria. Carry gaps through the PR and final report.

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
   - **A repository with `docs/verify/features/README.md` has a feature map:** an index, plus
     one file per main feature that says how to reach it, drive it, and prove it works. Read the
     index before booting, then pick every file whose feature the change touches: match changed
     files against the source paths under each file's **What it is**, and changed routes against
     the index's **Start at** column. Boot the way the index's *Start the app* section says, with
     its exports in the same shell call as `my-command-tools app start`, its setup run only
     against services on this machine, and its cleanup run after `app stop` on every path. Give
     the verification agent the absolute paths of the index and the picked files, not their text;
     when no file matches, give it the index alone and say so in the report. Name the map files
     this branch added or changed, and ask it to follow each of those literally, in order. The
     criteria decide the verdict, and the map only says how to get there. A map step the app no longer matches
     comes back as a `map: <file> | <what differs>` line: when this branch caused the difference,
     correct the file, commit it, and have the agent follow it once more; when it did not, name it
     in the report and leave the file alone. Without a map nothing changes: only when the app was
     booted, add at most one line to the report suggesting `$task-bootstrap`.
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
   the detected boot, the feature map paths step 2 picked, the static page URLs as routes to open, the screenshot directory (asking
   the screenshot helper's `dir` action for it when no worktree reported one), the device's
   `playwright-cli` command when `my-command-tools doctor` reports `playwright.installed`, that session name with its closing command, and the round ceiling. When
   the screenshot helper reports a baseline — the newest earlier run's shots — hand it over too,
   stated as for comparison only: the agent describes what changed in its observation lines,
   never copies a baseline image into this run's screenshot directory or records one, and
   captures a before/after pair in this run, the before on the base branch, or omits it. Each
   later round carries its own name, and the agent closes the session it opened, by that exact
   name, before it replies, on every ending including the failed ones. Continue the same agent with a message each later
   round, so the boot, the driver, and its repository context are paid for once. **On Codex, the
   verifier runs on the newest Terra.** It replies with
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
   - **A green round on the browser tier ends with one short video of the whole feature.** Put this
     in the brief: once the round is green, and never before, run
     `my-command-tools section clean-pass` and follow it. The agent plays one script in one call,
     from the starting route to the final result, at the pace of a person using the app, in 5 to 20
     seconds, and saves it as `clean-pass.webm` in the screenshot directory. The pull-request
     workflow publishes only that file, from a run recorded as green. The reply names it on a
     `recording:` line. When a second try also fails, the verdict stays green and the reply carries
     `gap: No video of the clean pass was recorded: <reason>.` When a green reply has neither, look
     for the file yourself and pass that gap when it is missing. A recording problem never changes
     the verdict and never costs a round. The HTTP and static tiers record nothing.
5. Repair in this run's own context, which holds the intent; the agent never edits code. Green
   ends the loop. Unverified and skipped end it too — neither improves by repeating. The one
   exception is a map file this branch made wrong: correct it and spend one round on it. Red is
   fixed, committed on this branch, and re-checked by messaging the same live agent against the
   same booted server. Stop at the ceiling and record the round count.
6. Stop the application through the repository helper on every path — green, red, skipped,
   refused, or stopped early, and only what that helper started, never by process name — then record the loop's driver tier, verdict, and round count
   beside the screenshots through the same helper, passing it each screenshot's label and
   sentence exactly as the agent wrote them, each gap the agent named, and one failure entry
   per failure the loop hit, plus the directory the screenshots were saved in when it is not
   the run's screenshot directory, which the helper copies in before recording, and report the
   verdict, tier, round count,
   the `exercised` line or what stood in the way, whether the intent was given or inferred,
   whether the contract or detection was used, the map files used with any `map:` line, the
   evidence path, and the clean pass video's path or the gap that says why there is none.
   - Record right after the last round, before any other commit: the record keeps `HEAD` as the
     commit that was verified, and the pull-request workflow ties the published evidence to it.
   - That record is what makes the screenshots publishable: the pull-request workflow publishes
     them when it says a browser tier took them, or says HTTP and carries a read-back for at
     least one image, captioned as rendered from recorded HTTP exchanges and not loaded in a
     browser, and publishes nothing without it. Hand the helper the agent's replies, saved
     in round order to a file with their `saw:` and `gap:` lines unchanged, as `--saw-file`,
     rather than retyping each line. The helper refuses to record, and writes nothing, while
     any image in the run has no line, and lists each by its absolute path in the shots
     folder: open each listed image there, look at it, write its label and one sentence
     from what it shows, and record again. Record every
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
