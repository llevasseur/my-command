---
type: feature
title: task-bootstrap
description: One-time per repo — interview the stack and generate that repo's own scripts/bootstrap-worktree.sh and/or "Worktree Setup" doc section, which task's Step 1.5 discovers, plus a feature map of how to drive and prove its main features.
tags: [command, workflow, setup]
timestamp: 2026-07-15
updated: 2026-12-29
dirty: true
---

# task-bootstrap

## Summary

A one-time-per-repo setup command: it interviews the repo's stack and generates a
`scripts/bootstrap-worktree.sh` and/or a "Worktree Setup" doc section so
[task](task.md) can bootstrap fresh worktrees (env symlinks, install, lazy codegen)
reliably. It also writes a feature map, `docs/verify/features/`, that tells a verifier how
to reach, drive and prove the app's main features.

## Flags / Parameters

- `--here` / `-h` — work on the current branch; no worktree.
- `--base <branch>` — branch the worktree off `<branch>` instead of `main`.
- `--draft` / `-d` — open the PR as a draft (passed to [pr](pr.md)).
- Everything after the flags is free-text **notes about the stack**, parsed off the
  `<command-args>` block, that seed the interview.

## Behavior

Inspects the project (package manager and lockfile, monorepo layout, gitignored env
files, generators and the package directories they run in, shell conventions),
interviews only for what it can't infer, then writes a repo-specific
`scripts/bootstrap-worktree.sh` and/or a "Worktree Setup" section in
`AGENTS.md`/`CLAUDE.md`. [task](task.md) Step 1.5 reads `bootstrapScript` and
`bootstrapped.ok` off `worktree begin`'s JSON, falls back to the doc
section, and only then to its generic fallback — the script is the
same one the toolkit's `worktree begin` runs by default, unless given `--no-bootstrap`.

The generated bootstrap MUST auto-detect the main checkout via `git rev-parse
--git-common-dir` rather than a hardcoded path or an assumed branch, symlink
gitignored env from it without copying or overwriting, install at the worktree
root, regenerate derived code from the worktree's *own* schema rather than
symlinking artifacts in, and refuse to run from the main checkout. It is committed,
never gitignored — only tracked files reach fresh worktrees. It is verified with
`bash -n`, `shellcheck` where available, and a package-manager-shim dry run before
shipping. An existing bootstrap is updated, not re-scaffolded: a second run adds only the
missing pieces, which is how an older repo gets a feature map.

## The feature map

Step 6.5 writes `docs/verify/features/`: an index (`README.md`) and one file per main
feature. [verify](verify.md) and [task](task.md) hand the matching files to the verifier, so
it does not work each feature out again.

The index holds a table of features with the route each starts at, the shared **Start the
app** setup, and the conventions for locators and viewport sizes. Each feature file has five
parts:

| Part | Says |
| --- | --- |
| What it is | The feature, with its pages, API routes and source paths. A change is matched against these. |
| Reach it | How a person gets there. |
| Drive it | Numbered steps with stable locators or routes, and the viewports that matter. |
| Proof | The visible result that shows it works. |
| Gotchas | Known traps, and what was **Not checked**, with the reason. |

- **It starts with the 3 to 5 main features,** proposed from the routes and navigation and
  confirmed in the run contract round. An app with one page gets one file.
- **Every file is followed twice in the running app.** The second pass is literal and on fresh
  data, because a first draft has steps its author filled in from memory. A file nobody
  followed is not committed.
- **It uses throwaway local data** and made-up values. It never reads a `.env` file.
- **It is skipped, and the report says so,** when there is no app to run, when the app does not
  come up, or when the device has no browser for an app with a UI.
- **In a repo whose `docs/` is an okq bundle,** the map files carry the bundle's frontmatter, and
  its validate command runs before the commit.
- One line in `AGENTS.md` tells agents to read the matching file before verifying, and to
  update it in the same PR when the feature changes.

## The Jira contract

A third interview round writes the contract [ticket](ticket.md) reads, behind
`--print-jira-contract` on the same terms as the run contract: JSON on stdout, exit 0,
handled ahead of the main-checkout guard.

**It asks only when it sees signal** — a Jira board URL in the notes passed to the
command, the Atlassian MCP server connected in this session, a Jira URL in the README,
or issue keys in branch names. None of the four means the repo has no Jira, which is a
complete answer: the flag is omitted and `/ticket` skips. A repo is never asked whether
it uses Jira when nothing in it says so. There is no `--board-url` flag; the notes are
the fast path, and the command's flags govern where the work happens rather than what it
writes.

**Signal is not consent, so the round opens with a yes/no.** A Jira existing near a repo
does not mean this repo's tickets belong in it, and an issue key in a branch cut years
ago says less still. On a no, a `jira-contract: declined` marker is written where the
contract would have gone — the spot the `--print-jira-contract` branch would have
occupied — and no such flag is emitted, which `/ticket` already reads as its skip case.
The marker exists for the *next* run of this command, which reads it during detection
and asks nothing; without it the stale signal re-opens the interview on every run
forever. Deleting the line is how the question is re-opened, and the command never
deletes it on anyone's behalf.

With a yes, the facts are **queried from Jira rather than recited**: the accessible
sites and the project, the project's issue types with their ids, and the live
transitions read off one real issue. The `start` and `review` entries each record four
facts — transition id, transition name, and the target status's id and name — because
`/ticket` checks the declared id and name against the live workflow before firing and
confirms the resulting status afterwards. The remaining answers are the forbidden
transitions with their reasons, the board, the sprint policy, the default issue type,
the blocking link type, and a default template per issue type.

**The board is a ladder of three paths, and only the last one asks.** A board URL in the
notes is parsed first, because it answers site, project key, and board id at once: the
team-managed `https://<site>/jira/software/projects/<KEY>/boards/<ID>`, the
company-managed form carrying an extra `/c/` segment, either of them with the trailing
`/backlog` the backlog view actually puts in the address bar, and the legacy
`/secure/RapidBoard.jspa?rapidView=<ID>&projectKey=<KEY>`. What it parses is confirmed
against the reachable sites and visible projects rather than trusted, so a URL pasted
from the wrong Jira is caught then instead of resolving to nothing at run time. With no
URL, the boards are looked up — the Atlassian MCP server exposes no board or sprint
tool, but `GET /rest/agile/1.0/board?projectKeyOrId=<KEY>` returns every board on the
project with its id and name, reached with the same auth `/ticket` uses for attachments:
an API token from the macOS Keychain under service `my-command-jira`, piped into `curl
--config -` so it never reaches argv. The boards are offered **by name**, since the name
is the part anyone recognizes, and a lone board is taken without asking and named. Only
with neither a URL nor a token does the command ask, and then **in prose rather than as
a structured choice**, because a URL is free text: it asks for the board's URL, never
for "the board id", and offers skipping Jira for the repo in the same breath — that skip
takes the decline path, marker and all.

**The sprint policy is the one answer with no URL behind it**, so it is asked outright —
`null`, a specific sprint id, or `"active"` for whichever sprint is open when a ticket
is created — with `"active"` offered as the default, being what a team working off a
board almost always means and the only one of the three that cannot go stale. Where a
board id is in hand, `GET /rest/agile/1.0/board/<ID>/sprint` lists that board's sprints
with a state on each, so the answer is checkable rather than taken on trust.

**Neither a `cloudId` nor an Atlassian account email is ever written**:
`/ticket` resolves the cloud id at run time from `site`, so a site migration cannot
leave a pinned id aimed at the wrong tenant, and it resolves the account email from
whoever is authenticated, because the contract is committed and shared while that email
belongs to the person running the command.

**The leg is additive and re-runnable.** A repo that already has
`scripts/bootstrap-worktree.sh` gains only the Jira contract — existing flags, guards,
symlinks, install, and codegen are left as they are — and an existing Jira contract is
updated in place rather than re-scaffolded. A repo carrying the declined marker is the
one case that is never re-asked.

Step 7 adds a changelog entry, commits only the files this command authored, runs
`/clean` and commits whatever that leaves, then `/pr`. Its own workspace comes
from `worktree begin --no-bootstrap`, since the script it is about to write
may not exist yet. It removes that workspace itself after `/clean` and `/pr` —
[pr](pr.md) only tears down worktrees its own session created — by stepping out with
`ExitWorktree` (`action: "keep"`) and running `worktree end --branch
chore/worktree-bootstrap`.

## Related

- Command source: `src/commands/task-bootstrap.md`
- Consumed by: [task](task.md) during worktree bootstrap, and when it verifies
- Consumed by: [verify](verify.md) — reads the run contract and the feature map
- Consumed by: [ticket](ticket.md) — reads the Jira contract this command writes
- Spec: [Adding a command](../specs/adding-a-command.md)
