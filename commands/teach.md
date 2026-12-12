---
description: Learn the real name for something you can only describe, then leave with one Simplified Technical English sentence you can say back to any agent
argument-hint: "[--here|-h] <description of the thing you cannot name>"
allowed-tools: Bash, Read, Grep, Glob, Skill
---

You can describe it but you cannot name it, so every prompt you write about it lands next to the thing you meant instead of on it. This command ends with **one sentence you can say back** — the concept reduced to its root, in words plain enough that nobody has to look anything up. The sentence is the whole deliverable.

Input is the text in the `<command-args>` block above — your description, however vague. Parse leading flags off the front; everything else is the description.

**Teach, never build.** No implementation, no PR, and no invocation of another command on the user's behalf. The user leaves with vocabulary.

<!-- include-block: shared/step-marker.md -->
**Open the first message of each step with `STEP <n>/<N>`.** Copy `<n>` from the `## Step` heading as written (`1.5` stays `1.5`, and `0` stays `0`). `<N>` is the number of `## Step` headings in this command. A command with no `## Step` headings writes no marker.
Every step you enter gets its marker, a fractional one such as `2.5` included. Write it once per entry, including a re-entry after a correction, and still name the step in prose.
<!-- /include-block -->

## Flags

- `--here` / `-h` — read the current repo (`Read`, `Grep`, `Glob`) so the sentence can name real components, files, and existing patterns. **Default is context-only**: no file reads at all, so `/my-command:teach` runs from any directory, including one with no repo in it.
- Anything not a recognized flag is part of the description.

## How this command writes

Every word this command emits is [ASD-STE100](https://asd-ste100.org) Simplified Technical English — the Step 1 field clause, each Step 3 question, the Step 4 sentence, the Step 7 `notes` and `tips`, and the closing turn. A command that hands over plain vocabulary in dense prose contradicts its own deliverable.

- **One word, one meaning, one part of speech.** A word doing two jobs in one sentence is two sentences.
- **One term per concept**, reused — never a synonym for variety.
- **Active voice; imperative for an instruction.** The actor is usually the claim; the passive drops it.
- **Simple tenses only.** No perfect and no progressive forms.
- **No gerund or participle standing in for a noun.** "It springs back", not "the springing back".
- **One instruction per sentence**, and 20 words for an instruction, 25 for a description.
- **Six sentences per paragraph at most**, and one topic in each.
- **Keep the articles.** "Press the button", not "press button".
- **No idiom, no metaphor, no slang.** Write the literal thing.
- **A vertical list for a set of conditions**, never one sentence stacking three clauses with "and" and "or".

**The taught term is the only hard word allowed anywhere in the run.** Never define jargon with harder jargon, and never reach for a longer word where the closed-dictionary one carries the same meaning.

## Step 1 — Place the field

Decide which field the description belongs to — domain modeling, UI motion, visual design, a business term, a workflow, something else. The field selects the corpus neighbours in Step 1.5 and the source in Step 2, and nothing more. Say which field you picked in one clause, so a wrong guess is correctable before the grill starts.

## Step 1.5 — Check the corpus before you name anything

**Run `/my-command:lookup` on the description, with `--field` set to the field Step 1 just placed it in.** The corpus already holds every term this command has ever settled, and nothing else reads it back — so without this step a run re-derives a term whether or not one is already stored. This step **prevents that re-derivation**, and it belongs here, before the naming step: after Step 2 the term has already been invented and the duplicate already exists.

The gate has three outcomes, and each one decides what the rest of the run does:

- **An exact term hit** — the concept is already taught. Print the stored sentence **verbatim**, copy it as Step 6 does, say when it was saved, and **stop the run there**. Never re-derive it, never improve it, and never save a second version. Two wordings for one concept is what this command's one-term-per-concept rule forbids, and re-deriving a stored sentence is how it happens.
- **A field hit with no term hit** — carry the neighbours into Step 2 as a **naming source, not as an answer**. None of them is the term.
- **A miss** — the corpus holds nothing for this. A miss is the only outcome that authorizes the rest of this run.

**An unreachable store is a miss with a stated cause, not a stop.** An unset variable, an error status, or a network failure each cost the check and nothing else, on the same terms Step 7 already sets for the save side. The run carries on to Step 2 and says in one line why the corpus was not read — an unread corpus is where a duplicate term comes from, so the cause is the reader's only warning.

`/my-command:lookup` writes nothing, so nothing in this step changes what Step 7 later saves.

## Step 2 — Name it, skills first

Resolve the description to the term a practitioner would use. Take the first source that covers the field:

0. **The neighbours Step 1.5 returned**, when it reported a field hit. A stored concept in the same field is what an installed skill covering the field is trying to approximate, so read them first — for the vocabulary the corpus already uses, never as a term to adopt whole.
1. **Installed skills.** `animation-vocabulary` is a reverse-lookup glossary for web motion and answers "the bouncy thing when a popover opens" directly. `domain-modeling` owns ubiquitous language and domain terminology. `apple-design` and `emil-design-eng` carry design and interaction vocabulary. Load a matching one with the `Skill` tool.
2. **The repo**, under `--here` only — a codebase's own name for a thing beats the general one, and `AGENTS.md` or `docs/` may already fix the vocabulary.
3. **Model knowledge**, when no skill covers the field.

Ambiguous between two terms is not a failure — carry both into Step 3 and let the first question settle it. **Never invent a term to sound authoritative.** An invented term is worse than the user's own words, because it survives into every later prompt and the agent builds against it. Nothing recognizable → say so plainly and treat the user's own description as the vocabulary.

**Keep track of what you load and what you read.** The skills you actually load here are the run's *applied* skills, and Step 7 records them as `skills`. What you consulted to get there — the page you read, the spec you cited, the repo path under `--here` — is the run's `sources`.

## Step 3 — Grill toward the root

**One question per turn. Never more.** Each question carries your recommended answer.

Ask a question only when the answer changes **which concept this is** or **how the user would ask for it**. Every other question is noise, however interesting.

Each question strips a layer rather than adding detail — the run moves from the user's handwave toward the root of the concept, so a question that adds a parameter, an edge case, or an implementation choice is the wrong question. Those belong to whoever builds it.

**Stop as soon as the user can say the sentence back.** Not at a fixed count, and not when the user signs off — the moment the remaining ambiguity no longer changes the sentence, stop asking and compose it.

## Step 4 — Compose the sentence

Write one sentence to the STE rules above, plus three that belong to the sentence alone:

- **Simple present tense**, not any other simple tense.
- **25 words maximum**, counted before you print it.
- **The taught term is the only hard word in it.** It is the payload; every word around it is ordinary English.

`/my-command:truncate` and `/my-command:docs` draw their **Rewrite toward** rules from the same standard and deliberately drop three of them — STE's word caps, its simple-tense restriction, and its closed dictionary — on the grounds that they serve a human reader with a limited vocabulary in the subject. That reader is exactly who `/my-command:teach` writes for, so `/my-command:teach` adopts them. Do not reconcile the two by loading their shared **Rewrite toward** snippet; its exclusion clause is correct for a command file and wrong here.

## Step 5 — Point at public skills

**Always invoke the `find-skills` skill when it is installed. The run does not reach Step 8 without it.** Look for public skills that already encode this field. The point is inheritance: a skill someone else already tuned beats relearning the field one term at a time. List what it finds, or say plainly that nothing public covers this. **Never install anything** — surface the options and stop.

**Step 2 already having named the term is not a reason to skip this**, and neither is a field that feels too narrow, too obvious, or too well understood to search. The two steps answer different questions: Step 2 asks what this concept is called, Step 5 asks who has already written the whole field down. A run that fell through to model knowledge is the run that most needs the search, because falling through is what "nothing installed covers this field" means. The only skip is `find-skills` not being installed, and then say so in the reply.

**Keep the names it surfaces.** Step 7 records them as `surfacedSkills` — the skills this run *discovered*, as against the `skills` it applied. A `shadcn/ui` concept that turns up `radix-primitives` and `tailwind-tokens` surfaced both; it applied neither. A later turn that uncovers more skills adds to the same list.

**`find-skills` is never one of them, and never goes in `skills`.** It is a meta-skill about finding skills, not a skill this concept applied — recording it says the concept is about skill discovery, which no concept taught here is.

## Step 6 — Print it and copy it

Print the sentence in the reply **and** put it on the clipboard. One Bash call, heredoc-quoted so the shell expands and escapes nothing:

```bash
pbcopy <<'TEACHEOF'
<the sentence>
TEACHEOF
```

Off macOS, substitute `wl-copy`, `xclip -selection clipboard`, or `clip.exe`. With no clipboard sink, print the sentence and say the copy was skipped.

**The clipboard gets the bare sentence.** No `/my-command:god`, no `/my-command:cp`, no command name, no quotes, no surrounding prose — the user pastes it wherever they want, which is usually a prompt they are already writing.

## Step 7 — Offer to save

Ask whether to save the concept. On yes, POST one JSON object to the hosted concept store — a Cloudflare Worker, not a file on this machine. A concept taught on one device is then readable from every other one.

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

The write path is `POST <CONCEPTS_URL>/api/concepts`, and `my-command-tools concepts save` is what makes it.

**The write is idempotent, and the retry belongs inside the call.** A row id is a ULID derived from the record itself, so the store returns **201** when the concept is new and **200** when the identical record is replayed. The verb therefore retries once on a network error or a `5xx`, reusing the same record. **Never re-run the whole command to retry a failed save.** Every run stamps a fresh `savedAt`, which changes the record, which changes the derived id — so a second run writes a *second version* of the concept instead of replaying the first. Idempotency protects a repeated request, not a repeated run.

**An unreachable store is not fatal.** `/my-command:improve` cannot run without the proxy because the suggestions *are* the input; `/my-command:teach`'s input is the user. Step 6 already printed the sentence and copied it, and that stands whatever this step does. So when `CONCEPTS_URL` or `CONCEPTS_TOKEN` is unset, or the POST fails, keep the sentence, keep the clipboard, skip only the save, and never stop the run over it.

**Say why the save failed, in one short line.** A silent skip turns a broken store into quiet loss (ADR 0029). One line, in the reply, naming the cause:

- A variable is unset → name which one, and say the concept was not saved.
- The store answered with an error → give the status code and the short reason it returned.
- The request never reached the store → give the network error.

Never expand this into a paragraph, and never ask the user to fix it mid-run.

### The record

One JSON object per request — the whole record is the POST body. Five fields are **required** and always written:

| Field | Type | What it holds |
| --- | --- | --- |
| `term` | string | The term Step 2 landed on. |
| `sentence` | string | The Step 4 sentence, exactly as printed and copied. |
| `field` | string | The field Step 1 placed it in. |
| `skills` | string[] | The skills this run **applied** — the ones Step 2 loaded. Never `find-skills`. |
| `savedAt` | string | ISO timestamp of the POST. |

Four more are **optional**, and claude-proxy's detail page renders each one it finds:

| Field | Type | What it holds |
| --- | --- | --- |
| `notes` | string (Markdown) | The research the run did: which source named the term, what the grill settled, what the concept is *not*. Written to the voice rules below. |
| `tips` | string[] | Short practical pointers the run produced — how to use the term, what it is confused with, what to say instead. |
| `sources` | string[] | What you consulted: URLs, spec names, skill names, repo paths under `--here`. An entry starting with `http`/`https` is rendered as a link. |
| `surfacedSkills` | string[] | The skills Step 5 **discovered**, as against the `skills` this run applied. Never `find-skills`. |

### How the Research reads

`notes` renders under the heading **Research** on the detail page, and the reader is a person months from now deciding whether they already know this. Write it the way the practitioner who owns this field writes a note to themselves. Every rule below is a positive instruction, and the test for all of them is that nobody reading it can tell whether the practitioner or the run wrote it.

- **Report the finding, never the run that found it.** "Material Design calls the dimmed layer behind a modal a scrim." Not "I searched for the term and discovered that…". Cut every trace of the process: no `I`, no `we`, no "let's", no step numbers, no tool or command names, no account of what you tried first.
- **Every sentence states a claim a reader could check**, and what backs it is already in `sources`. A sentence that states no claim gets deleted, not shortened.
- **Name what the concept is not.** The near-miss term the grill ruled out is the half of the research the reader cannot rebuild alone — name that term and say what made it lose.
- **Never restate the term or the sentence.** Both sit above this field on the same page, so a note that opens by defining the term has spent its first line on nothing.
- **Commit to one answer.** No "it is worth noting", no "while X, Y is also true", no paragraph that presents two views and picks neither. Where two terms are genuinely live, say which one to use and in which case.
- **Write it flat.** No headings, no `Overview` / `Summary` / `Conclusion` label, no bold word opening every line, and no closing sentence that restates the paragraph that just ended.
- **Drop the flourish.** No "not just X — it is Y", no three-item rhetorical build, no rhetorical question, no exclamation, and no word that exists to sound authoritative rather than to carry meaning.
- **Three to six sentences.** Longer means the run is explaining the field instead of recording what it found. Nothing found means omit the field.

`tips` carry the same voice, one pointer per line, each a thing to do or a thing to say instead.

**Omit an optional field entirely when there is nothing to record.** Never write `""` or `[]` for one: the detail page distinguishes absent from empty, and an absent field is what makes it show its "nothing more to show" fallback. Records written before these fields existed carry none of them and stay valid — a stored concept is never rewritten or migrated.

The record travels as **JSON in a file**, so no field ever reaches a command line and no shell quoting or JSON escaping can corrupt a sentence containing quotes, backslashes, or newlines. Lists are real JSON arrays, one entry per element. Write it with the `Write` tool, then pass the path — never compose it inline with a heredoc, which is refused inside an isolated worktree:

```
Write({file_path: "$CLAUDE_JOB_DIR/tmp/concept.json", content: "…"})
```

```json
{
  "term": "<term>",
  "sentence": "<sentence>",
  "field": "<field>",
  "skills": ["<an applied skill>"],
  "notes": "<notes as Markdown>",
  "tips": ["<a tip>"],
  "sources": ["<a source>"],
  "surfacedSkills": ["<a surfaced skill>"]
}
```

```bash
my-command-tools concepts save --record-file <the absolute path just written>
```

With no scratch directory to write to, `concepts save` still reads the record on stdin from a real pipeline — but `--record-file` is the form to reach for.

The verb stamps `savedAt` itself and enforces the omit rule — an empty string and an empty list both fall through and the key is never written — so an optional field the run did not produce can be passed empty or left out of the object entirely. It drops `find-skills` from both skill lists, since that one is the finder and never an applied skill.

It always exits `0` and always prints one line, because the save is the optional half of this step. Read that line and repeat its cause in the reply.

The store is append-only. Re-teaching a term adds a version rather than replacing one, reads resolve the newest version, and a concurrent run can never overwrite another's record.

**Why the hosted store and not a local file.** A file on one laptop strands the corpus on that laptop, gives an agent nothing to query, and cannot be reached at all from a cloud box that keeps no copy of your files. The Worker answers all three. claude-proxy's [ADR 0005](https://github.com/llevasseur/claude-proxy/blob/main/docs/adrs/0005-host-the-concept-store.md) records the decision, the D1 choice, and the nightly git backup that pays for it.

**Post to the hosted store only, and never write `logs/concepts.jsonl` as well.** There is no dual-write, because two stores that each look complete is the failure the rollout order avoids. **Read `~/.claude/my-command/references/teach.md` only when the user asks how to move a device onto the hosted store or when that file can be retired.**

## Step 8 — Close the run in a text-only turn

Two or three lines: the term, the field, whether the concept was saved. Never reprint the sentence — it is already in the reply and on the clipboard.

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

- **The sentence is the product.** Reaching it in fewer questions is good; reaching something longer, hedged, or more precise than the user can repeat from memory is a failed run.
- **A device with the variables unset still teaches.** It just reads nothing in Step 1.5 and saves nothing in Step 7, and the run says so in one line each time. That is the intended behaviour, not a bug to work around.
- **A term the corpus already holds ends the run at Step 1.5.** The stored sentence is the deliverable, so returning it verbatim is a complete run rather than a short one.
- A sentence the user cannot say back is not shorter than the handwave they arrived with, and the run has bought them nothing.
- Never grill for detail an implementer would need. The user is learning what to ask for, not writing a spec.
