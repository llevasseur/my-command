---
description: Take one complex idea all the way to merged, unattended — grill it against the repo's specs and ADRs, record every decision /my-command:dev made as a real ADR, chart it as a wayfinder campaign, build the tickets in waves through /my-command:manage, and land the campaign PR
argument-hint: "[--slug <s>] [--into|-i <branch>] [--parallel|-p <n>] [--sequential] [--rounds <n>] [--dry-run|-n] [--no-grill] <complex idea> | --resume <slug>"
---

Take **one complex idea** and drive it to merged into the campaign's **integration branch** — the repository default unless `--into` names another — with **no human in the loop**. This command composes the existing suite — `/my-command:wayfinder` charts and tracks, `/my-command:manage` schedules, `/my-command:god` merges, `/my-command:task` implements — and **reimplements none of it**. It cuts no branch, writes no ticket code, opens no PR itself, and issues no merge of its own: every one of those already has an owner, and a second owner corrupts the run.

What it does own is the part nothing else covers: **the decisions it makes on the human's behalf, and the record of them**. An unattended run of this size makes calls a human would otherwise make, and a call made in passing and never written down is the failure this command exists to prevent.

Your input is the text in the `<command-args>` block above. Parse leading flags off the front; everything else is the **idea**.

<!-- include-block: shared/step-marker.md -->
**Open the first message of each step with `STEP <n>/<N>`.** Copy `<n>` from the `## Step` heading as written (`1.5` stays `1.5`, and `0` stays `0`). `<N>` is the number of `## Step` headings in this command. A command with no `## Step` headings writes no marker.
Every step you enter gets its marker, a fractional one such as `2.5` included. Write it once per entry, including a re-entry after a correction, and still name the step in prose.
<!-- /include-block -->

## Flags

- `--slug <s>` — the campaign slug handed to `/my-command:wayfinder start`. Absent it, `/my-command:wayfinder` picks one.
- `--into <branch>` / `-i <branch>` — the campaign's **integration branch**: what the campaign base branch `wayfinder/<slug>` is cut from, and what the planning PR and the campaign PR merge into. Absent the flag, that branch is the `defaultBranch` `my-command-tools state` reports. Neither path hardcodes a branch name: `main` is never written into a decision here, and neither is whatever branch one campaign happened to name. Step 1 resolves it once as `<integration branch>`, and every later step names that resolved term rather than re-deriving it.
  - **It is not `--base`, and `--base` is not it.** `--into` is the merge target; `--base` is the cut point; neither implies the other, and that distinction is unchanged. Ticket runs still go out as `/my-command:god --base wayfinder/<slug> --into wayfinder/<slug>` — the campaign base named twice — so this flag changes what the *campaign base branch itself* is cut from and merged into, never where a ticket lands.
- `--parallel <n>` / `-p <n>` — cap how many tickets are in flight at once. Forwarded to `/my-command:manage`, whose **hard cap is 8**; a larger value is clamped there and the clamp is reported.
- `--sequential` — one ticket at a time regardless of file-scope independence. The escape hatch from waves, and forwarded to `/my-command:manage` as its own `--sequential`.
- `--rounds <n>` — override the grill's 12-round cap.
- `--dry-run` / `-n` — grill the idea, print the campaign it would chart (the resolved `<integration branch>` and where it came from, the tickets, the waves, the branch names the map would own, and every decision it would record as an ADR), then **stop**. No ADR is written, no branch is cut, no PR is opened, and nothing is dispatched.
- `--no-grill` — skip phase 1 entirely. The idea goes straight to charting, and no decision ADR comes out of a grill that never ran.
- `--resume <slug>` — resume the surviving campaign named by `<slug>`. Mutually exclusive with an idea: see *Resume is always explicit*.
- Anything not a recognized flag is part of the idea.

**Resume is always explicit.** `/my-command:dev <idea>` **always starts a new campaign**. It never reads the plans directory looking for a map whose goal resembles the idea, and it never infers that an idea it was handed is a continuation of something already in flight. Resuming is `--resume <slug>` and nothing else. An inferred resume silently appends tickets to a campaign the human never named, and there is no human in this run to catch it.

## Step 1 — Settle the run before anything is spawned

**Never ask me a question.** This command runs unattended end to end. Where a decision is missing, it is **decided and recorded** (Step 3), not deferred. Where a precondition is genuinely unmet — no git repo, an unresolvable command, `--resume` naming a slug with no map — stop and say what is missing.

1. `my-command-tools state` — one call gives `branch`, `defaultBranch`, `root`, and `worktree`. **The default branch comes from that call**; this command never hardcodes `main`. `<default branch>` below means that value.
2. **Resolve the campaign's integration branch here, once.** `<integration branch>` is the `--into <branch>` value when that flag was typed on this invocation, and the `<default branch>` from step 1 otherwise. Every later step names `<integration branch>` — the campaign's cut point at Step 4, the planning-PR merge target at Step 4, and the campaign-PR merge target at Step 7 — so nothing downstream re-reads the flag or re-derives the branch. **Announce which branch it resolved to and where that came from** (the flag, or the repo default), so the campaign's target is stated rather than inferred. Confirm it exists on origin before anything is cut from it: a typo'd integration branch is a campaign built on nothing, and this run has no human to catch it.
3. Resolve every command this run composes — `/my-command:wayfinder`, `/my-command:manage`, `/my-command:god`, `/my-command:pr` — from what is actually installed on this device, the way `/my-command:task` Step 0 resolves an added command. An unresolvable one is a stop, not a workaround.
4. Under `--resume <slug>`, read the surviving map at `<plans>/wayfinder-<slug>.md` **before deciding anything** and jump to Step 6. The map, not memory, says which tickets are done — and the map's `**Integration branch:**` header, not `--into`, is where a resumed campaign's integration branch comes from. `/my-command:wayfinder` records it at start for exactly that reason, so a resume that re-derived it could retarget a live campaign mid-flight.
5. Confirm the idea is genuinely complex. An idea that charts into fewer than three tickets is not worth this pipeline — say so and name the single `/my-command:task` or `/my-command:god` invocation that does the job.

## Step 2 — Grill the idea

Skipped entirely under `--no-grill`.

<!-- include-block: shared/batched-discovery.md -->
### Discovery runs as one batched pass

Whenever a phase of this command looks at more than one file:

1. **List every path, pattern, and probe first, then send them as parallel calls in one turn.** Read each file once, and pass every path to a single `git diff <base>...HEAD -- <path> <path> …`. `PreToolUse` gates refuse the serial, re-read, and per-item shapes and explain why when they do.
2. **After a compaction, continuation, or hand-off, `Read` every file the next edit pass will write, in one batch, before editing** (an `offset`/`limit` slice counts). `Edit` and `Write` reject a file this session has not read, and a summary or shell output does not count as a read. Re-running the rejected `Edit` cannot clear the error.
<!-- /include-block -->

That applies to the grill's own reading: `docs/specs/index.md`, `docs/adrs/index.md`, and every spec or ADR an answer is grounded in are enumerated from those two indexes and read in one turn, not one file per round.

**Spawn exactly ONE griller, and keep it alive for the whole grill.**

- The first round is one `Agent` call with **`subagent_type: "mycommand-griller"`**, handed the idea, the repo's okq specs index (`docs/specs/index.md`), and the ADR index (`docs/adrs/index.md`). That definition is what makes the griller read-only and holds it to one question per round, so the spawn prompt carries the idea and those two indexes rather than a restatement of the role.
- **Every round after that is a `SendMessage` to that same agent.** Never a fresh `Agent` call per round. A fresh griller re-derives the whole repo context every round, so the context is paid for once per round instead of once per grill, and the questions restart from a reading that has already been answered.
- `SendMessage` resumes that agent and returns as soon as the send is accepted; **the griller's reply arrives afterwards, as a task notification, not as the tool call's return value**. So a round is: send, let the call return, wait for the notification, then answer. Do not read the send's acknowledgement as the answer.

**The griller asks ONE question at a time**, mirroring the `grilling` skill, which is explicit that multiple questions at once are bewildering. The reason is sharper than politeness: **batching questions lets a weak answer hide among strong ones**, and the weak answer is exactly the one that becomes an unrecorded decision. Tell the griller so in its spawn prompt, and hold it to one question per round.

**Answer every question, and ground every answer in this repo.** An answer cites the okq spec or ADR it comes from **by path** — `docs/specs/<name>.md`, `docs/adrs/<nnnn>-<slug>.md` — and quotes or paraphrases what that document actually says. A fact the repo already holds is looked up, never guessed at and never asked about.

**The grill is ONE pass, on the IDEA ONLY.** It stress-tests what is being built and why — not the decomposition the idea later charts into, not a ticket's implementation, and not the plan `/my-command:wayfinder` writes. There is no second grill of the resulting tickets.

**It ends at the first of two things:** the griller declares it has no open questions, or **12 rounds** have run. `--rounds <n>` replaces the 12. Then the griller is done — do not send it another round for anything except the one bounded re-grill in Step 6.

## Step 3 — Record every decision this run made as a real ADR

This is the central requirement of this command, not a bookkeeping tail.

**An answer this run could not ground in an existing spec or ADR is a decision this run made itself.** That is the whole test. If Step 2 answered a question from `docs/specs/…` or `docs/adrs/…`, the repo decided it. If the answer came from judgement, it is **this command's** decision, made in a run with no human in it.

**Record it immediately as a real ADR in `docs/adrs/`, committed alongside the work that depends on it — NEVER only in the wayfinder map.** The map is ephemeral scaffolding: `/my-command:wayfinder` deletes it and every plan beside it when the campaign closes. A decision recorded only there is deleted at exactly the moment the code that depends on it lands, which is the point at which someone first needs it.

Each such ADR carries, in its frontmatter:

```yaml
decided-by: /my-command:dev
ratified: false
wayfinder: <slug>
grill-round: <n>
```

and, where it applies:

```yaml
needs-human: true
```

- Its **Status** section states plainly that the decision was **proposed by `/my-command:dev` and has not been ratified by a human**.
- Its **Context** section **quotes the griller's question verbatim**, so the reader sees the question that forced the call rather than a summary of it.
- `needs-human: true` marks a decision that **also looks like a human's call to make** — a product choice, a naming or interface commitment, anything irreversible — as opposed to an implementation detail this run was right to settle. When in doubt, mark it: an over-marked decision costs a line in a PR body, an under-marked one ships a product call nobody chose.

**This command NEVER blocks and NEVER asks me a question.** It decides, marks the ADR, and carries on. **The campaign PR body then LEADS with the list of `needs-human` decisions** (Step 7), so the human's review is the place those calls actually get made — which is what makes deciding-and-recording safe rather than presumptuous.

**No tooling change is needed for any of these keys, and they are queryable.** MyCommand's ADR 0003 established it for the `dirty` flag: `okq validate` accepts frontmatter keys beyond the OKF core, and `okq --bundle docs find --where <KEY=VALUE>` matches arbitrary keys, with an unset key matching nothing rather than erroring. So the convention rides on behaviour that already exists — `okq --bundle docs find --where ratified=false` lists everything this run decided, and `--where needs-human=true` narrows it to the calls a human still owes.

<!-- include-block: shared/rewrite-toward.md -->
### Rewrite toward

These govern **how a sentence you are already shortening comes out**. They are not a license to rewrite voice — the `Never rewrite for voice` rule still holds — and they are not a reason to touch a sentence you were not otherwise cutting.

- **One instruction per sentence.** Split a sentence carrying two.
- **One term per concept.** Reuse the doc's existing word every time it appears. A synonym introduced for variety reads as a second thing.
- **The warning before the step it guards.** A caveat trailing its instruction arrives after the reader has acted.
- **Active voice, imperative for an action.** "Run the gate", not "the gate should be run" — the passive drops the actor, and the actor is usually the claim.
- **Literal over idiomatic.** Replace "paper over", "silently under-check", "fakes a pass" with what they actually mean.
- **At most three nouns in a row.** Break a longer cluster with `of` or `for`.
- **Explicit conjunction scope.** "Never do A or B" leaves how far the negation reaches ambiguous. Name each side.
- **Uppercase MUST / MUST NOT / SHOULD / MAY** where the obligation is the point ([RFC 2119](https://www.rfc-editor.org/rfc/rfc2119)). Preserve the doc's existing force; never soften or strengthen it to fit the form.

Deliberately **not** adopted from [ASD-STE100](https://asd-ste100.org) Simplified Technical English, which these rules are drawn from: its closed ~900-word dictionary, its sentence-length caps, and its restriction to simple tenses. Those serve a human reader with a limited English vocabulary. Here they cost precision and buy nothing.
<!-- /include-block -->

Those govern the ADR prose this step writes. They are not a licence to rewrite an ADR that already exists.

## Step 4 — Chart the campaign

**Invoke `/my-command:wayfinder start` DIRECTLY — not through `/my-command:manage`.** `/my-command:manage` plans a branch name per unit, and the wayfinder map already owns those names. Routing the charting through it would give one campaign two branch-naming authorities, and the map would lose.

```text
/my-command:wayfinder --unattended start [--slug <s>] --integration <integration branch> <the idea, as grilled>
```

`--integration` is `/my-command:wayfinder`'s own flag for this and is **read on `start` alone**: it names the branch `wayfinder/<slug>` is cut from and written into the map's header, after which every later `/my-command:wayfinder` operation reads the branch out of the map. Type it on the `start` invocation whatever `<integration branch>` resolved to — passing the repo default explicitly costs nothing and keeps the campaign's target stated in the map rather than inferred from what `state` happened to report.

**Give every ticket its context list while the grill is fresh.** Each plan ends with `/my-command:wayfinder`'s **Start here** list. Fill it from what the grill and the charting already opened: the files and line ranges the ticket will change or call, and each spec, ADR and Step 3 decision that applies to it. The agent that builds the ticket receives it with the criteria. It is a starting point, and that agent can always look further.

`/my-command:wayfinder start` writes the campaign map and its task plans and **opens the planning PR through `/my-command:pr`**. That planning PR merges to the integration branch:

```text
/my-command:god --into <integration branch> <merge the planning PR>
```

`--into` names the **merge target** and `--base` names the **cut point**; neither implies the other, so the planning merge names the integration branch explicitly. The planning PR has to land before any ticket branch is cut, so the integration branch carries the plans the ticket runs read.

Under `--dry-run` / `-n`, print the charted campaign — **naming the resolved `<integration branch>` and whether it came from `--into` or the repo default**, so the campaign's target is visible before anything runs — and **stop here** — before the map is written, before the branch is cut, before any ADR from Step 3 is committed.

## Step 5 — Build the tickets

**Hand `/my-command:manage` the ticket set and nothing else.** Not the idea, not the grill, not the decomposition — `/my-command:wayfinder` already did the decomposing, and the map owns the branch names. `/my-command:manage`'s job here is **scheduling**: lanes, waves, the concurrency cap, and collecting the results.

**One unit per ticket, and each unit is one `/my-command:wayfinder` invocation:**

```text
/my-command:wayfinder --unattended --defer-checks execute NN
```

`--defer-checks` lets the next wave start as soon as a ticket merges. `/my-command:manage` checks each ticket's claims beside the waves, holds the tickets that depend on a broken one, and dispatches one fix into `wayfinder/<slug>`.

`--unattended` is **typed into every unit's invocation**, because it is never inherited — not from this command, not from the map, not from the campaign's start operation. That is what routes ticket execution to `/my-command:god` and authorises the ticket merge.

Do not type `--delegate`, `--base`, or `--into` on the `/my-command:manage` invocation. Each ticket lands on the campaign base branch because `/my-command:wayfinder` passes it through itself:

```text
/my-command:god --base wayfinder/<slug> --into wayfinder/<slug> <the plan's criteria>
```

— the campaign base named twice, once as the cut point and once as the merge target. That pairing is unaffected by this run's `--into`: `--into` sets where the *campaign* lands, and a ticket still lands on `wayfinder/<slug>`. A ticket that cannot be given `--into wayfinder/<slug>` is a stop, not a merge into the integration branch.

**Each ticket `/my-command:manage` dispatches uses a fresh agent per stage.** `/my-command:god` sees that it was dispatched, so it gives the build to one agent. `/my-command:review` gives the fixes to another, which starts from a short handoff note. This run adds nothing to make that happen, and never asks one agent to do both.

**Waves are the DEFAULT.** Run as many tickets in parallel as the **file-scope lanes** allow, bounded by `/my-command:manage`'s existing hard cap of **8**. Two tickets editing one file on a shared base branch is a conflict this run would pay **unattended, with no human at the merge** — which is why the lanes are the bound rather than the ticket count. `--sequential` is the escape hatch; `--parallel <n>` caps concurrency below the lanes. Both forward to `/my-command:manage` untouched.

A campaign of fewer than three tickets goes straight to `/my-command:wayfinder --unattended execute NN`, one ticket at a time, with no `/my-command:manage` in the middle: `/my-command:manage` documents that a goal decomposing into fewer than three units is not worth an orchestrator. Those tickets are built in this session, and only their review fixes go to a fresh agent.

**Then complete each landed ticket**, one invocation per ticket, after its PR has merged into the campaign base:

```text
/my-command:wayfinder complete NN
```

That is what deletes the ticket's plan, appends what was *actually built* to the map's Completed log, and drops its Active tasks row. A ticket that merged but was never completed leaves the map claiming work that is already done.

## Step 6 — Failure handling, bounded at one round

`/my-command:manage` already spends **at most one retry** on a failed unit. When that retry also fails, this command spends **exactly ONE additional round** on that ticket:

1. **Re-grill the ticket** — one `SendMessage` to the same griller from Step 2, carrying the ticket and the cause of the failure.
2. **Re-plan it** — update its plan file through `/my-command:wayfinder`.
3. **Re-dispatch it** — one more `/my-command:wayfinder --unattended execute NN`.

**One round, and no more.** `/my-command:manage` documents why: an orchestrator that re-plans until everything succeeds does not terminate, and the second re-plan is where a run stops being able to say what it did.

A ticket `/my-command:manage` still holds at the end counts as failed too: spend its round on the ticket whose check failed, then dispatch the held one.

**If that round also fails, FALL BACK.** The campaign does not vanish and it does not merge:

- **`/my-command:wayfinder close` still runs**, so there is a campaign PR for a human to review.
- **Do NOT merge it** to the integration branch. No `/my-command:god --into <integration branch>`.
- **Do NOT retire the wayfinder scaffolding.** The map and the failed ticket's plan are kept alive — deleting them is what makes the campaign unresumable.
- **Report**: which ticket failed, its cause, both rounds spent, the campaign PR, and `--resume <slug>` as the way back in.

**`/my-command:dev --resume <slug>`** then reads that surviving map, **skips the tickets already recorded complete**, re-dispatches the outstanding ones through Step 5, and closes through Step 7. It re-grills nothing and writes no new campaign.

## Step 7 — Land the campaign

```text
/my-command:wayfinder --unattended close
```

`/my-command:wayfinder close` opens the **campaign PR** through `/my-command:pr` from `wayfinder/<slug>` to the integration branch the map records — the same `<integration branch>` Step 1 resolved — and this merges it:

```text
/my-command:god --into <integration branch> <merge the campaign PR>
```

**The campaign PR body LEADS with the `needs-human` decisions.** Before the merge, read the body `/my-command:pr` wrote and confirm the list from Step 3 is at the top of it — every ADR carrying `needs-human: true`, each as its path and its one-line decision. `okq --bundle docs find --where needs-human=true` is the list. If the body does not lead with it, edit the body so it does, then merge. A human's review of this run is the only place those calls get made, and a list buried under a change summary is not a review.

<!-- include-block: shared/merge-command-forms.md -->
### Merge command forms

The merge steps are where this pipeline's failed shell calls concentrate, and almost every one is a rejected merge re-issued verbatim. Read the error text and branch on it; never send the same call twice.

- **Merge only on a passing full run that covers the exact commit being merged:** green PR checks that run the repo's tests, or, where the repo has none, a passing `my-command-tools verify` on that commit. A merge from the base or a late fix makes a new commit, so an earlier run no longer covers it.
- **Merging a PR into the default branch** is `gh pr merge <number> --<method>`, issued **once**, and **never with `--delete-branch`**. That flag runs a local branch cleanup after the merge, which fails with `fatal: '<default>' is already used by worktree at …` on any device that keeps the default branch checked out — so the merge lands and the call still exits 1, reporting a failure for work that succeeded. Delete the branch as its own step instead — see the cleanup bullet below. Its rejections are states, not usage errors:
  - `Merge already in progress`, or a failing `mergePullRequest` GraphQL call — GitHub accepted a merge and is still processing it. **Do not re-issue it.** Read the outcome instead: `my-command-tools prs view <number>`, whose result already carries `state`, `mergedAt`, and `mergeStateStatus`. `MERGED` is success, and the run continues at its next step. Only a PR that settles back to `OPEN` is merged again, and then once.
  - Pending required checks — a wait, not a refusal. Re-issue the identical command **with `--auto`** and record the PR as queued.
  - `not mergeable`, `BLOCKED`, or `BEHIND` — the default branch moved. Run `/my-command:mc -t <branch>`, then retry the merge once.
  - Never reach for `--admin`, `gh api -X PUT .../merge`, or a `GH_TOKEN=` re-run to get past any of these.
- **Deleting a branch once its PR is merged** is `my-command-tools cleanup --branch <branch>`, and it replaces composing the local and remote deletions by hand. It settles both halves from the PR rather than from git's answer, which is what makes the two recurring post-merge errors unreachable rather than merely explained: a squash merge leaves no shared history, so `git branch -d` calls the branch unmerged and the verb deletes it on the PR's evidence instead; GitHub's auto-delete setting takes the remote ref at merge time, so the verb asks `git ls-remote` first and reports `already-absent` as an outcome rather than pushing a delete that exits 1. Its answer names both halves — read `local.reason` and `remote.reason` and move on. `local.reason: "not-merged"` is the one refusal that means something: no merged PR was found and the branch's commits exist nowhere else, so escalating to `git branch -D` by hand would discard them. `--keep-remote` and `--keep-local` skip a half deliberately. A worktree still holding the branch reports `checked-out` with the path; `my-command-tools worktree end --branch <branch>` removes that first.
- **Merging the default branch into a branch** addresses a worktree by path rather than by changing directory: `git -C <path> merge --no-edit origin/main`, `git -C <path> diff --name-only --diff-filter=U`, `git -C <path> push origin HEAD`. Never `cd <dir> && git …`: a worktree session is rarely where that path resolves (ADR 0026). The toolkit takes the path as a flag for the same reason: `my-command-tools verify --cwd <path>`.
- A refusal that comes from the harness rather than from `gh` is final. Surface it and carry on with the rest of the run.
<!-- /include-block -->

Then let `/my-command:wayfinder` retire its own scaffolding — the map and every plan — as its close operation already documents. This command deletes none of it by hand.

## Nesting

`/my-command:dev` → `/my-command:manage` → `/my-command:wayfinder` → `/my-command:god` → `/my-command:task` → `/my-command:clean` + `/my-command:pr` + `/my-command:review` is **six levels of nesting**, and this repo's closing-turn contract holds at **every** level. A nested run that spends a text-only turn ends the whole assistant turn and strands every step its parent still owes (ADR 0022).

So each level tells its own case apart, and being deep in a stack changes nothing about which case applies:

- **This command, invoked by me directly**, is outermost and closes in a text-only turn.
- **This command, dispatched as a subagent**, closes in a text-only turn too — its final message is a report *to* the dispatching session, so nothing of that session's is waiting behind it.
- **This command, invoked inline by another command with the `Skill` tool**, hands back without spending a text-only turn.
- **A command this run invokes inline** is nested and hands back; **a command this run dispatches as a subagent**, and the griller, both close in turns of their own — and **a subagent's report is never this run's turn**. After the griller's notification arrives, and after `/my-command:manage` returns, this run still owes its own closing message.

A subagent can itself spawn a subagent and then continue it with `SendMessage`, which is what makes the long-lived griller work when `/my-command:dev` is itself running as a subagent. That was verified as an experiment rather than assumed.

## Notes

- **This command implements nothing.** No branch, no commit, no PR, no merge, no worktree teardown, no plan file written by hand. `/my-command:wayfinder` owns the map and the plans, `/my-command:manage` owns the schedule, `/my-command:god` owns the merge, `/my-command:task` owns the implementation.
- **Never batch-merge the ticket branches onto the integration branch.** Every ticket lands on the campaign base branch `wayfinder/<slug>`, and the campaign PR is the one PR off it.
- **A decision made and not recorded is the failure mode of this command**, more than a failed ticket is. A failed ticket is visible in the report; an unrecorded decision is invisible until someone hits it.
- **Never merge a red PR, never force-push, never reach for `--admin`.** A campaign multiplies whatever it authorises.
- <!-- include: shared/approval-own-call.md -->**A command that may need approval goes in its own Bash call** — `git fetch`, `git config`, and, as a narrow exception to the general rule to chain dependent mutations, branch-lifecycle operations such as checkout/switch, pull, remote-branch inspection, and local branch deletion. Folding one into an `&&` chain escalates approval to the whole compound command and costs a turn plus a retry. Put status output, pipes, and follow-up verification in separate read-only calls.<!-- /include -->
- Report the campaign slug, the map path, every ticket and its outcome, the `needs-human` decisions, and the campaign PR. Reuse the claim and deploy results `/my-command:manage` and each `/my-command:god` already gave, in their wording. Then run `my-command-tools section unit-checks` and follow step 2 of its *At the end* part, over only the lines this run adds. <!-- include: shared/text-only-turn.md -->Deliver that report in this run's **closing turn** — the terminal step below — rather than alongside the tool call that precedes it.<!-- /include -->

## Step 8 — Close the run in a text-only turn

<!-- include-block: shared/closing-turn.md -->
Only a message with text and zero tool calls ends the turn and records an outcome.

- **Typed by the user, or dispatched with the `Agent` tool:** after the last tool call returns, close in a text-only turn.
- **Invoked by another command with the `Skill` tool:** this run hands back without spending a text-only turn, which would strand the parent's remaining steps. Put the report and marker as text in the same message as the parent's next tool call.

Either way:

- Anchor it before the first tool call: make "close the run in a text-only turn" (nested: "hand back to the invoking command in its next turn") the last todo item. Mark it done alongside the last real work, never in a call of its own.
- Every exit closes this way: shipped, nothing to do, a failed gate, blocked, refused, or waiting for my answer. An early stop says where, what is on the branch, and `/my-command:revive <thread id>` when known.
- The first line states the outcome on its own. The last line, alone and written once, is `RETURN /<command>`, the name this run was invoked under, with any namespace prefix.
- Answer my messages, and recap prompts or notices after a compaction, in text before more tool calls: say where the run stands, and restore a lost anchor. A compaction is not an ending.
- A `SendMessage` or `Agent` result is not this close. Write your own.
<!-- /include-block -->

For this command: lead with whether the campaign **merged into its integration branch** — named, along with whether that came from `--into` or the repo default — was **left open for review** after the bounded failure round, or **stopped** before charting. Then the slug, the ticket outcomes, the ADRs this run wrote — naming the `needs-human` ones first — and, on a fallback, `--resume <slug>` as the way back in.
