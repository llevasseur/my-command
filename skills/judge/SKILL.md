---
name: judge
description: Judge claude-proxy's fired suggestions against the raw session transcripts they came from, confirming the ones the transcripts support with context written from what the agent was doing and dismissing the ones the rule misread, then recording both verdicts for each bucket in one call.
---

# Judge Session Suggestions

Parse `--range <spec>`, `--dry-run`, `--report` and `--days <n>`. There is no free-text argument; report anything else rather than interpreting it. Read `CLAUDE_PROXY_STORE` from the environment. Its parent is the log directory the suggestion tooling reads, and the claude-proxy repository is three levels above that log directory (`<checkout>/stacks/claude/logs`), confirmed by its `stacks/claude/server/package.json`. A store at the root `logs/sessions` is stale: when the directory two levels above it holds `stacks/claude/server/package.json`, use that directory's `stacks/claude/logs/sessions` for this run, and say in the next message and the report that `CLAUDE_PROXY_STORE` is stale, with both paths and that the user must change it where it is set. Never edit shell or device config. Run the tooling from the checkout as `pnpm --silent --filter @agent-proxy/claude-server suggestions …` with `LOG_DIR` set to the log directory; pnpm exits 0 when a filter matches no package, so empty output is a failed read. Stop with an explanation when the variable is unset, the path is missing, or the repository is not there. Never search the filesystem for the checkout and never fall back to a hardcoded path.

A rule fires from counts and node positions and cannot see what the agent was doing, so it reports a real slowdown and a misread with the same confidence. This skill decides which of the two each suggestion is. It is the precondition for `$improve`, which composes criteria from confirmed suggestions only, so an unjudged bucket is one whose findings cannot become a change.

**Report mode.** With `--report`, skip every step below and the claude-proxy checkout: run `my-command-tools rules report --days <n>` (default 30 days) and report what it returns. Each gate refusal and each prose rule counted in step 8 is a rule fire; the report lists the rules with at most one fire in the window on current models, each with its last fire on any model, as retirement candidates. Read its notes first, because a thin window or gates that were off makes every zero weak. It retires nothing and edits no command.

1. List the buckets that are **dirty** — complete and unjudged — within the range, as structured data. Those are the only buckets to touch. Never judge a bucket short of its full ten sessions, because its counts are still changing and a verdict recorded now describes numbers that will not exist. Never judge a bucket already marked judged, because considered notes would be overwritten with fresh guesses. If nothing in the range is dirty, stop and say so: that is the good outcome, not a failure.
2. State the read cost before reading. A bucket is roughly 55 KB of transcripts typically and about 180 KB at worst. A few buckets is an ordinary run; dozens is a backfill measured in megabytes, so name the bucket count and rough total and ask before starting. The amnesty operation draws a line under history without reading any transcript, and is the alternative to offer.
3. For each dirty bucket, list its fired suggestions with detail. Keep each suggestion's source sessions and, for each source, the node positions in that transcript that matched. Those positions are what makes a verdict better than an impression: they name the turns the rule looked at. A suggestion with no sources has nothing to check, so dismiss it as unverifiable and say that is why.
4. Read the bucket's ten transcripts in **one batched pass**. Enumerate every transcript path from the source thread ids first, then issue all of the reads together in a single turn. Never loop one read per file across ten turns — the file list arrives complete here, which is exactly what invites walking it. Read each transcript once and use the matched node positions to know which part decides the verdict, not as a reason to read it again. Reading cost is not the concern; batching is.
5. Return exactly one verdict per fired suggestion. A bucket is marked judged as a whole, so a suggestion left without a verdict is one silently accepted. **Confirmed** carries a note written from the transcript at the matched nodes: what workflow phase was running, what it was trying to do, and what the slow shape actually was. Never restate the rule's own generated detail string — it is already stored, it is arithmetic, and paraphrasing it reads as corroboration while adding no evidence. When there is genuinely nothing to add beyond what the rule said, say that plainly instead of padding. **Dismissed** names the gap between what the rule counted and what was happening: read-only calls that were a deliberate probe where each answer chose the next, one error message from two unrelated causes, a guardrail correctly refusing something, a re-read of a file another agent had just rewritten. "Looks like a false positive" is a verdict with the evidence left out.
6. Judge the suggestion, not the rule. A rule wrong in this bucket may be right in the next, and a rule wrong in every bucket is a separate finding — a defect, derived from the dismissal record and dispatched as a criterion by `$improve`. Getting each bucket's verdicts right honestly is what makes that pattern visible; dismissing a rule wholesale short-circuits it.
7. A dry run stops here, having reported the dirty buckets, the suggestions in each, and the transcripts it would read, and having recorded nothing.
8. Record each bucket's confirmations and dismissals in a **single** invocation carrying both verdict sets — not one call per suggestion, and not a confirm call followed by a dismiss call. That call is what sets the bucket's judged flag, so splitting it means a run that dies between halves leaves the bucket judged with half its verdicts missing. Check the tool's own help for the exact form for attaching a note to a confirmation and a reason to a dismissal rather than guessing it; a verdict stored without its note cannot be repaired, because the bucket will not be re-read. Verify the reported counts match what was sent, treat a shortfall as a failed bucket to be re-judged rather than a partial success, and do one bucket at a time so a failure names one bucket instead of an unknown subset. Then, for each confirmed suggestion whose slow shape is exactly what a prose rule from `my-command-tools rules list` forbids, record one fire per source session with `my-command-tools rules fire --rule prose/<name>`, carrying the model, session id and start time from that transcript's header, plus the suggestion id, bucket and thread id. A confirmation matching no prose rule, and any dismissal, records nothing.
9. Report the range read, which buckets were judged, how many suggestions were confirmed and dismissed in each, and any bucket that failed to record.

## Rules

- A dismissal is not a regression. Regressed means a dated fix did not hold; dismissed means the finding was never true. They carry opposite consequences, and conflating them escalates against something that never happened.
- A dismissal is not a deliberate skip either. A skip passes over a real finding; a dismissal says the finding is false.
- Never confirm to be safe. A confirmation is what lets a suggestion become a criterion and then a standing rule for every future session, so confirming what the transcript does not show turns a counting error into policy.
- Never dismiss to be quick. The transcripts are the only thing that can separate these, and reading them is the entire cost of this skill.
- This skill writes only to claude-proxy's own store and the rule-fire record beside it. It creates no branch, edits no file, and makes no commit.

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
