---
description: Read the hosted concept store before a term is named, so a concept the corpus already holds is never named a second time
argument-hint: "[--field|-f <field>] [--limit|-l <n>] <term or description>"
allowed-tools: Bash, Read
---

The corpus already holds every term `/my-command:teach` has ever settled. Unread, it lets a concept be taught twice under two wordings whose sentences disagree (ADR 0029). This command is the **gate** that stops that: it reads the store, and its answer decides whether a `/my-command:teach` is allowed to start.

Input is the text in the `<command-args>` block above. Parse leading flags off the front; everything else is the term or the description to look up.

**This command is read-only and writes nothing to the store, ever.** Every request is a `GET`. It never posts, never saves, never re-teaches, and never edits a stored record. A concept that turns out to be wrong is not this command's to fix.

<!-- include-block: shared/step-marker.md -->
**Open the first message of each step with `STEP <n>/<N>`.** Copy `<n>` from the `## Step` heading as written (`1.5` stays `1.5`, and `0` stays `0`). `<N>` is the number of `## Step` headings in this command. A command with no `## Step` headings writes no marker.
Every step you enter gets its marker, a fractional one such as `2.5` included. Write it once per entry, including a re-entry after a correction, and still name the step in prose.
<!-- /include-block -->

## Flags

- `--field` / `-f <field>` — the field the concept belongs to (`UI motion`, `domain modeling`, a business area). It selects the neighbours in outcome 2. Without it the run has only the query to go on, and neighbours come from the search alone.
- `--limit` / `-l <n>` — how many neighbours to list. Default 10.
- Anything not a recognized flag is part of the term or description.

## The three outcomes are the whole design

A lookup is not a search. It ends in exactly one of three outcomes, and the outcome — not the result count — is what the caller acts on:

1. **An exact term hit.** The stored Simplified Technical English sentence comes back **verbatim**, and the run **stops**. That sentence is the entire deliverable `/my-command:teach` exists to produce, so re-deriving it would yield a second wording for one concept — the thing `/my-command:teach`'s own one-term-per-concept rule forbids.
2. **A field hit with no term hit.** The neighbours come back **as context for the naming step, never as the answer**. A stored concept in the same field is what `/my-command:teach`'s first naming source — an installed skill covering the field — is trying to approximate, so handing those neighbours to the naming step improves it. Handing them back as though one of them were the term does not.
3. **A miss.** Say so and exit. **A miss is the only outcome that authorizes a `/my-command:teach` at all.**

Only an exact term match is outcome 1 — the query equal to a stored `term`, compared trimmed and without case. A search result that merely mentions the query is a **neighbour**, and belongs to outcome 2 with the rest of them. There is no fourth outcome, and a near miss is never promoted into outcome 1 to save a run.

## Step 1 — Read the store

<!-- include-block: shared/concepts-store.md -->
### The concept store

**The store is a hosted service, and every call into it goes through one toolkit verb.** It is a Cloudflare Worker over D1, and it is the source of truth for every concept `/my-command:teach` has ever saved. `my-command-tools concepts` is the only thing that speaks to it — never hand-roll a `node -e` block or a `curl` against it. The verb is what `Bash(my-command-tools:*)` allowlists, so it runs without an approval round-trip, and an inlined snippet costs one on every run.

**Both halves of the address come from the environment, and the verb reads them itself.**

- **`CONCEPTS_URL`** — the base URL of the Worker. `IDEAS_URL` is read first and `CONCEPTS_URL` is the documented fallback, because ideas and concepts are one dataset behind one Worker.
- **`CONCEPTS_TOKEN`** — the shared bearer token, sent as an `Authorization: Bearer <token>` header. `IDEAS_TOKEN` is read first and `CONCEPTS_TOKEN` is the fallback, for the same reason.

**Never print the token, never write it into a file, and never put it on a command line or in a URL** — a token in a query string lands in the transcript, in shell history, and in the Worker's request log. `printenv CONCEPTS_URL` is safe to read; **never run `printenv CONCEPTS_TOKEN`**. The verb reads both variables from `process.env` inside its own process, so neither value ever reaches an argument, and a record being saved travels **as a file path or on stdin** rather than as arguments for the same reason. Prefer `--record-file <path>`: write the JSON with the `Write` tool and hand over the path, with no shell in between, exactly as `commit --message-file` and `pr --body-file` already work. Composing the record inline means a heredoc, and that shape is refused inside an isolated worktree.

**Every subcommand prints exactly one status line on stdout and always exits `0`.** Read that line; it is the outcome, and nothing else in the run overrides it. `--json` returns the structured result instead, for a caller that wants the fields rather than the line.

**An unreachable store is a stated skip, never a stop.** Name the cause in one short line — which variable was unset, the status code and the short reason it returned, or the network error — and carry on. Never stop the run over it, and never ask the user to fix it mid-run. **Never work around it by touching a local file**: `logs/concepts.jsonl` is a backup of the store, not a second copy of it, so writing to it forks the corpus and reading it answers from a snapshot of unknown age.
<!-- /include-block -->

The store is read in a fixed order, and the first thing that answers decides the outcome:

1. `GET /api/concepts/concept?term=<query>` — the exact term. A `200` is outcome 1 and the run stops there. A `404` is this probe saying only that the corpus has no concept under that exact term.
2. `GET /api/concepts/search?q=<query>` — BM25 full text. A result whose `term` equals the query is promoted to outcome 1; every other result is a neighbour.
3. `GET /api/concepts?field=<field>` — the field listing, run only when `--field` was given. A row whose `term` equals the query is promoted to outcome 1 on the same terms as step 2; every other row joins the neighbours from step 2. The promotion is not an optimization: a concept the term probe missed and BM25 did not rank still *is* the exact term, and reporting it as a neighbour would invite `/my-command:teach` to name it a second time.

Neighbours found at the end of that order is outcome 2. Nothing found is outcome 3.

One call runs that whole order:

```bash
my-command-tools concepts lookup "<the term or description>" --field "<the field>" --limit <n>
```

Leave `--field` off when the run has no field, and `--limit` off to take the default of 10.

The verb always exits `0` and always prints one first line naming the outcome — `term hit:` followed by a `sentence:` line carrying the stored sentence unmodified, `field hit:` followed by one `- term [field] sentence` line per neighbour, or `miss:` with the cause appended when the corpus could not be read. Read that line; it is the outcome, and nothing else in the run overrides it.

## Step 2 — An unreachable store is a miss with a stated cause

**A store this run could not read is a miss, not a stop.** The same reasoning `/my-command:teach` already applies to the save side applies here: the run keeps going, and the failure costs the check rather than the work. Never stop the run over it, and never ask the user to fix it mid-run.

**Say the cause, in one short line**, so a reader can tell a corpus that holds nothing from a corpus that was never read. The difference matters here more than it does on the save side: an unread corpus authorizes a `/my-command:teach` that may well duplicate a stored term, and only the stated cause says so.

- A variable is unset → name which one, and say the corpus was not read.
- The store answered with an error → give the status code and the short reason it returned.
- The request never reached the store → give the network error.

Never expand this into a paragraph.

## Step 3 — Report the outcome

Print the outcome plainly, in the shape it earned. **Never re-word a stored sentence** — it is the deliverable of the run that produced it, and a paraphrase here is the second wording this command exists to prevent.

- **Term hit** — the stored sentence on its own line, exactly as the store returned it, then the term, the field, and a note that older versions exist when the store reported more than one. Put the bare sentence on the clipboard as well, the way `/my-command:teach` Step 6 does, so it is usable in the prompt the user is already writing:

  ```bash
  pbcopy <<'LOOKUPEOF'
  <the stored sentence>
  LOOKUPEOF
  ```

  Off macOS, substitute `wl-copy`, `xclip -selection clipboard`, or `clip.exe`. With no clipboard sink, print the sentence and say the copy was skipped. Then **stop** — no `/my-command:teach`, no second wording, no improvement of a sentence that is already the answer.
- **Field hit** — the neighbours as a short list, one `term — sentence` per line, under one line saying plainly that none of them is the term and that they are context for naming it. Never present the closest neighbour as the answer.
- **Miss** — one line saying the corpus holds nothing for this, plus the cause when the store could not be read, and `/my-command:teach <the description>` as the next step.

**Teach nothing here.** This command reads; it does not name, grill, or compose a sentence. A miss hands the work to `/my-command:teach` and ends.

## Step 4 — Close the run in a text-only turn

Lead with the outcome — term hit, field hit, or miss — in one line.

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

## Notes

- **The outcome is the product, not the rows.** A run that lists five plausible concepts without saying which of the three outcomes it reached has answered a search, not a gate.
- **A device with the variables unset still answers.** It answers miss, and says which variable was unset. That is the intended behaviour, not a bug to work around.
- The store is append-only and reads resolve the newest version of a term, so a term hit is the current wording rather than the first one.
