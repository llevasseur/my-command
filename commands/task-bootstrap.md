---
description: Interview a repo's tech stack and its run contract, then generate that repo's own worktree bootstrap (scripts/bootstrap-worktree.sh and/or a "Worktree Setup" doc section) that /my-command:task's Step 1.5 discovers and /my-command:verify reads, plus a feature map of how to drive and prove its main features. One-time per repo; keeps /my-command:task device- and project-agnostic.
argument-hint: "[--here|-h] [--base <branch>] [--draft|-d] [notes about the stack]"
---

Set up a **repo-local worktree bootstrap** so a fresh `git worktree` behaves like the main checkout — and so the device-wide `/my-command:task` command never has to hardcode this repo's paths. `/my-command:task` Step 1.5 looks for exactly this: a `scripts/bootstrap-worktree.sh` (or a "Worktree Setup" section in `AGENTS.md`/`CLAUDE.md`).

It also writes a **feature map**, `docs/verify/features/`: how a verifier reaches, drives and proves each main feature in the running app.

Run it **once per repo** — or to update an existing bootstrap when the stack changes. **On a repo that already has a bootstrap, add only what is missing** and leave the rest as it is.

The `<command-args>` block above: parse leading flags off the front; anything else is free-text **notes about the stack** that seed the interview.

<!-- include-block: shared/step-marker.md -->
**Open the first message of each step with `STEP <n>/<N>`.** Copy `<n>` from the `## Step` heading as written (`1.5` stays `1.5`, and `0` stays `0`). `<N>` is the number of `## Step` headings in this command. A command with no `## Step` headings writes no marker.
Every step you enter gets its marker, a fractional one such as `2.5` included. Write it once per entry, including a re-entry after a correction, and still name the step in prose.
<!-- /include-block -->

## Flags

Where the work happens, as in `/my-command:task`.

- `--here` / `-h` — work on the current branch; no worktree.
- `--base <branch>` — branch the worktree off `<branch>` instead of `main`.
- `--draft` / `-d` — open the PR as a draft (passed to `/my-command:pr`).

## Step 1 — Set up the workspace

Same as `/my-command:task` Step 1, based on **live** git state from `my-command-tools state`:

- **Default:** `my-command-tools worktree begin --branch chore/worktree-bootstrap --no-bootstrap`, then `EnterWorktree` at the `path` it reports. <!-- include: shared/enter-worktree.md -->**The `path` `worktree begin` printed is this run's working root: resolve every read, edit, commit and `--cwd` under it as an absolute path, whether or not the session itself ever moves.** That is the documented mode rather than a recovery from something refused. **`EnterWorktree` only moves the session, and only a run you invoked directly, in the repo this session started in, has any reason to call it.** A run dispatched with the `Agent` tool starts with its cwd already *at* a repository root, where the tool refuses — "the current working directory … is the repository root" — so a dispatched run does not call it at all and works by absolute path from its first call (ADR 0023). Where it is called, the form is `EnterWorktree({path: "<absolute path>"})` with the path copied byte for byte from the `path` field — never `name`, which asks for a *new* worktree and is refused for a session that already made one another way, and never a relative or reassembled path, which is not in `git worktree list`. **Decide teardown with entry, because it is not `ExitWorktree({action: "remove"})`:** a worktree `my-command-tools worktree begin` created is not the session tool's to remove, so step out with `ExitWorktree({action: "keep"})` and then run `my-command-tools worktree end --branch <branch>` from outside the path.<!-- /include -->
- **That branch already exists from an earlier run,** locally or on origin: add `-2`, or the next free number.
- **`--base <branch>`:** the same call plus `--base <branch>`.
- **`--here`:** stay on the current branch; if `state` reports `onDefaultBranch`, create a feature branch first and say so.

Don't pass `--bootstrap` — the bootstrap you're creating doesn't exist yet, so this command's own worktree can't use it. That's expected; a fresh worktree here only needs git, which it has.

## Step 2 — Detect the stack (before asking anything)

Read the repo so you ask only about what you can't infer:

- **What is already here:** an existing bootstrap script, each contract flag it answers, a "Worktree Setup" section, and the files in `docs/verify/features/`. Later steps ask about and write only the missing pieces. Change an existing piece only when it fails or the stack moved, and say so.
- **Package manager + install:** lockfile decides it — `pnpm-lock.yaml`→`pnpm install`, `package-lock.json`→`npm ci`, `yarn.lock`→`yarn install`, `bun.lockb`→`bun install`. Non-JS stacks: `Cargo.toml`, `go.mod`, `pyproject.toml`/`poetry.lock`, `Gemfile`, etc.
- **Monorepo layout:** `workspaces` in `package.json`, `pnpm-workspace.yaml`, `turbo.json`, `nx.json`.
- **Gitignored env files:** find `.env` / `.env.*`, then test each with `git check-ignore` — only the **gitignored** ones are symlink candidates (tracked env like `.env.example` stays put).
- **Derived/generated code + its generator:** `schema.prisma`→`prisma generate`; `codegen.ts`/`codegen.yml`→`graphql-codegen`; TanStack route trees; `*.proto`; etc. Map each generator to the `package.json` script that runs it **and the package dir it runs in**.
- **Repo conventions:** existing `scripts/` shebang style + `set -euo pipefail`; whether a `CHANGELOG.md` or changelog command exists; `shellcheck` availability.
- **Boot + routes:** a `dev`, `start`, or `preview` script in `package.json`; a health or readiness endpoint; the route directories a framework implies (`app/`, `pages/`, `routes/`, `src/routes/`).
- **Jira signal — and only signal.** Four things count, and the first outranks the rest because it is also the *answer*: a **Jira board URL in the notes** passed to this command (`https://<site>/jira/software/projects/<KEY>/boards/<ID>`, and the variants Step 3.6 parses), the **Atlassian MCP server connected** in this session, a **Jira URL in the README** (`*.atlassian.net/browse/…`, or a project or board link), and **issue keys in branch names** (`git branch -a` carrying `<PROJECT>-<number>`). None of the four present means this repo has no Jira, which is a complete answer — record it and ask nothing. There is no `--board-url` flag: the notes are the fast path.
- **A recorded opt-out outranks every one of those.** An existing bootstrap carrying the `jira-contract: declined` marker Step 3.6 writes means this repo was already asked and already said no. Record no-Jira and ask nothing, however loud the signal.

## Step 3 — Interview to confirm + fill gaps

Present what you detected and ask only for the unknowns and confirmations — one tight round, using AskUserQuestion for structured choices. If the notes in the arguments already answer something, don't re-ask.

- Confirm the **env files** to symlink.
- Confirm the **install** command.
- For each **generator**: confirm command + package dir; add any you missed.
- **Generation granularity:** lazy by target (recommended for monorepos) vs all-at-once; name the targets.
- **Extra setup:** native builds, `docker compose up`, DB migrate/seed, config-file copies, tool installs.
- **Output form:** committed `scripts/bootstrap-worktree.sh` (recommended) / a "Worktree Setup" doc section / both.

## Step 3.5 — Second round: the run contract

`/my-command:verify` and `/my-command:task` Step 2.6 boot this repo's app and check the change inside it. They need
four facts. Ask for them in one round; skip whatever Step 2 already settled.

- **Boot** — the command that starts the app. `pnpm dev`, `make serve`, whatever it is.
- **Health** — a URL that answers once the app is up, path included.
- **Login** — a seeded dev account, in the repo's own shape. Optional: leave it out when the repo
  has no account that is safe to commit, and let the map's sign-in file say how to get a session. Say plainly when asking:
  it is used only against a localhost URL the verification run itself booted, and never against
  any other host.
- **Routes** — a map of source glob to route. `src/settings/**` → `/settings`. Several entries
  is normal, and a diff matching none is what lets a verification round skip itself.
- **API suite** — optional, and only for a repo with its own API tests. The command that runs
  them from the repo root, the directory holding their HTML report's `index.html`, and any URL
  that returns the app's outbound-call journal as JSON. It becomes the contract's `api` object,
  and an API-only change is then verified by that suite and photographed from its report rather
  than probed with ad hoc `curl`. Detect it first: a `test:api`, `test:e2e` or similar script, or
  a report directory the test config names.
- **Features to map** — propose the 3 to 5 main features, from the routes and the navigation, and
  have me confirm them. An app with one page has one feature. Step 6.5 writes the map.

**A boot command that starts several servers prints the main one's address first.** `app start`
takes the first address in the log and accepts any HTTP status as healthy, so a healthy boot
proves neither the database nor the other servers. Say in the map what does prove them.

Nothing to boot — a library, a CLI, a docs repo — is a real answer. Record it, emit no contract,
and `/my-command:verify` skips. Step 6.5 then skips the map too. Never invent a boot command to fill the
field.

**The browser driver is not a fifth fact, so never ask for one.** A verification run reads it
off `my-command-tools doctor` as a device fact and reaches its browser tier through a global
`playwright-cli` when the repo has no Playwright of its own — so the contract stays these four
facts, and the generated bootstrap never installs Playwright or downloads a browser to raise a
tier.

## Step 3.6 — Third round: the Jira contract

`/my-command:ticket` creates and moves this repo's Jira work items, and it hardcodes none of this repo's
values — it reads them from a contract this step writes.

**Ask only when Step 2 saw signal and found no opt-out marker.** No signal means no Jira: record
that, emit no contract, and move on.

**Open the round with a yes/no — write a Jira contract for this repo?** Ask it once, before any of
the lookups below.

**On a no, write the opt-out marker where the contract would have gone**, then stop. In
`scripts/bootstrap-worktree.sh` that is the spot the `--print-jira-contract` branch would have
occupied; in a doc section it is the `## Jira` heading's spot:

```bash
# jira-contract: declined — this repo was asked and opted out.
# Delete this line to re-open the question on the next /my-command:task-bootstrap run.
```

Emit **no** `--print-jira-contract` flag beside it.

With a yes, **query Jira for the facts rather than asking me to recite them.**

1. **Resolve the site and project — from a board URL when the notes carry one.** It answers site,
   project key, and board id at once. Four shapes:

   - `https://<site>/jira/software/projects/<KEY>/boards/<ID>` — team-managed.
   - `https://<site>/jira/software/c/projects/<KEY>/boards/<ID>` — company-managed. The `/c/`
     segment is the only difference, and it is the part that gets dropped when a URL is retyped
     rather than copied.
   - Either shape with a trailing `/backlog`. That is what the backlog view puts in the address
     bar, so it is what most people actually copy.
   - `https://<site>/secure/RapidBoard.jspa?rapidView=<ID>&projectKey=<KEY>` — the legacy form,
     still what an old bookmark or a wiki page hands you. `rapidView` is the board id.

   **Confirm what you parsed instead of trusting it.** `getAccessibleAtlassianResources` for the
   sites this account can reach, then `getVisibleJiraProjects` for the key. A URL naming a site
   this account cannot reach, or a key that site does not have, is a URL pasted from the wrong
   Jira — say so and ask for the right one, because the alternative is a contract that resolves
   to nothing the first time `/my-command:ticket` runs.

   With no URL in the notes, resolve the same two facts the same way: the sites from
   `getAccessibleAtlassianResources`, and the project key from the signal Step 2 found, confirmed
   with `getVisibleJiraProjects`.
2. **Read the project's issue types** — `getJiraProjectIssueTypesMetadata` — and record each one's
   **name and id**.
3. **Read the transition ids from a real item.** `getTransitionsForJiraIssue` against one existing
   issue in the project returns the live transition ids and names. Ask which transition means
   *work has started* and which means *ready for review*, and record for each: the transition id,
   the transition name, **and the target status's id and name**. All four, because `/my-command:ticket`
   checks the declared name and id against the live workflow before it fires anything, and
   confirms the resulting status afterwards.
4. **Ask which transitions are forbidden**, and why. Closing an item, skipping QA, reopening —
   whatever this team does not let a tool do. Each entry carries its reason, because that reason
   is what `/my-command:ticket` reports when one is asked for.
5. **Ask the remaining four:** the board, the sprint policy, the default issue type, and the link
   type used for a blocking relationship. The last two are plain `AskUserQuestion` choices off
   what steps 2 and `getIssueLinkTypes` already returned. The board and the sprint are not.

   **The board is three paths tried in order, and only the last of them asks.**

   1. **A board URL parsed in step 1** already carries the id. Ask nothing.
   2. **Otherwise look the boards up — when the API token is there.** The Atlassian MCP server
      exposes no board or sprint tool, but the Agile REST API does, and the auth is the one
      `/my-command:ticket` already uses for attachments: an API token from the macOS Keychain under service
      `my-command-jira`, the account being the email `atlassianUserInfo` resolves, piped into
      `curl --config -` so it never reaches argv. Probe first — `security find-generic-password
      -s my-command-jira -a <resolved account email> -w >/dev/null 2>&1` — and treat a non-zero
      exit as the absent case rather than an error:

      ```bash
      security find-generic-password -s my-command-jira -a <resolved account email> -w | sed 's/^/user = "<resolved account email>:/; s/$/"/' | curl --silent --show-error --fail --config - --url "https://<site>/rest/agile/1.0/board?projectKeyOrId=<KEY>"
      ```

      That returns the project's boards under `values`, each with an `id` and a `name`.
      **Present them by name through `AskUserQuestion`** — the name is the only part of a board
      anyone recognizes, and the id is the part this contract needs. A project with exactly one
      board needs no question at all: take it, and say which one you took.
   3. **No URL and no token — then ask, in prose.** Not `AskUserQuestion`: a URL is free text
      rather than a discrete choice, and a picker with nothing to pick is a worse way to ask for
      one. Ask for the board's **URL** — whatever the address bar shows on the board or its
      backlog — never "the board id", which nobody knows and everybody would have to go look up.
      Offer **skipping Jira for this repo** in the same breath, because someone who cannot
      produce a board URL may be telling you this repo does not want a contract after all; a skip
      here takes the decline path above, marker and all.

   **The sprint policy is the one answer with no URL behind it**, so ask it outright: `null` for
   no sprint, a specific sprint id, or `"active"` for whichever sprint is open when a ticket is
   created. **Offer `"active"` as the default** — it is what a team working off a board almost
   always means, and it is the only one of the three that cannot go stale. With a board id in
   hand the answer is checkable rather than taken on trust: `GET
   /rest/agile/1.0/board/<ID>/sprint` through the same authenticated `curl` lists that board's
   sprints, each carrying a `state` of `future`, `active`, or `closed`. A board with an open
   sprint confirms `"active"` means something here; a board with none is worth saying out loud
   before recording it.
6. Map each issue type to the template it usually wants — `story`, `bug`, `chore`, `spike`, or
   `technical`. It is a default: `/my-command:ticket` picks by whether the change is user-visible and may
   override it.

**Never write `cloudId` or an Atlassian account email into the contract.** `/my-command:ticket` resolves
both at run time — the cloud id from `site`, the email from whoever is authenticated.

**This leg is additive and re-runnable.** A repo that already has `scripts/bootstrap-worktree.sh`
gains **only** the Jira contract: existing flags, guards, symlinks, install, and codegen are left
as they are, and an existing Jira contract is updated in place.

## Step 4 — Recommendations (rules the generated bootstrap MUST follow)

Design the bootstrap around these, and explain each as you apply it:

- **Auto-detect the main checkout** via `git rev-parse --git-common-dir` → its parent dir. Never hardcode absolute paths. This is what makes the script portable *and* independent of which branch the worktree sits on.
- **Branch/base-agnostic.** `/my-command:task` and its callers create worktrees off `main`, off a `--base <branch>`, or check out an existing `--target <branch>` — so the bootstrap must never assume `main` or any branch. Operate only on (a) the worktree's own working tree and (b) the main checkout as the env source of truth. Regenerate derived code from the **worktree's own** schema so a non-`main` base with a different schema is handled correctly — never symlink or copy generated artifacts in (they'd reflect the wrong branch and hide drift).
- **Symlink gitignored env** from the main checkout (single source of truth) — never copy or edit; skip any missing; never overwrite an existing file.
- **Install** with the repo's package manager at the worktree root.
- **Regenerate lazily** by target; docs-only work can skip generation.
- **Refuse to run from the main checkout** (guard: detected main == worktree root → exit non-zero).
- **Commit it, don't gitignore it.** Only *tracked* files land in fresh worktrees (where `/my-command:task` looks for it), and teammates who share the `/my-command:task` command should get the bootstrap too. Keeping it free of machine-specific paths (via auto-detection) is what makes committing safe.
- **Print the run contract behind `--print-verify-contract`.** It prints `{boot, health, login, routes}` as JSON on stdout, exits 0, and does nothing else — no install, no symlink, no codegen. Add an optional `stop` command when the repo has its own teardown, such as freeing ports or deleting build output: `my-command-tools worktree end` runs it inside the worktree before it reaps processes and removes the checkout. Add an optional `api` object when the repo has its own API test suite: `{"suite": "<shell command run from repo root>", "report": "<repo-relative dir holding the suite's HTML report index.html>", "journal": ["<URL returning the outbound-call journal as JSON>", ...]}`. Only `suite` is required. The verifier's `http` tier then runs that suite instead of ad hoc `curl`, and screenshots the report and each journal URL as the PR's evidence (ADR 0035). Handle it **first**, ahead of the main-checkout guard: a caller asking what the contract is has no worktree yet, and the guard would refuse it.
- **Print the Jira contract behind `--print-jira-contract`**, on the same terms: JSON on stdout, exit 0, nothing else, handled first alongside `--print-verify-contract` and ahead of the main-checkout guard, since `/my-command:ticket` asks for it from wherever it is standing. It prints `{site, projectKey, board, sprint, defaultIssueType, issueTypes, lifecycle, never, linkType}` and **never a `cloudId`**. Emit the flag only where Step 3.6 got a yes; a repo with no Jira — and a repo that declined — omits it and `/my-command:ticket` skips. Where the answer was a decline, the `jira-contract: declined` comment goes in the flag's place so the next run of this command reads it instead of re-asking.
- **Omitting the contract is allowed.** A bootstrap without the flag makes `/my-command:verify` fall through to detection — the `dev`/`start`/`preview` script, and the real bound port read out of the startup log. Emit the flag when the answers are worth pinning; leave it out for a repo with no app.
- Match repo conventions: shebang + `set -euo pipefail`, `chmod +x`.

## Step 5 — Write the bootstrap

- Write `scripts/bootstrap-worktree.sh` (and/or the doc section) per the answers, following every rule in Step 4; `chmod +x` the script.
- If emitting a doc section, add a short **Worktree Setup** heading to `AGENTS.md`/`CLAUDE.md` (whichever the repo uses) that points at the script or lists the steps.
- Skeleton to adapt (JS/monorepo shown — swap in the detected stack):

```bash
#!/usr/bin/env bash
set -euo pipefail
# The run contract, first: /my-command:verify asks for it from anywhere, worktree or not.
if [ "${1:-}" = "--print-verify-contract" ]; then
  cat <<'JSON'
{
  "boot": "pnpm dev",
  "health": "http://localhost:3000/api/health",
  "login": {"email": "dev@example.com", "password": "dev-only"},
  "routes": {"src/settings/**": "/settings", "src/api/**": "/api/health"},
  "api": {
    "suite": "pnpm test:api",
    "report": "reports/api",
    "journal": ["http://localhost:3000/__journal"]
  }
}
JSON
  exit 0
fi
# The Jira contract, on the same terms. Emit this branch only where Step 3.6 got a yes.
if [ "${1:-}" = "--print-jira-contract" ]; then
  cat <<'JSON'
{
  "site": "example.atlassian.net",
  "projectKey": "ENG",
  "board": 12,
  "sprint": "active",
  "defaultIssueType": "Task",
  "issueTypes": {"Task": {"id": "10002", "template": "technical"}},
  "lifecycle": {
    "start":  {"transitionId": "21", "transitionName": "Start work", "statusId": "3", "statusName": "In Progress"},
    "review": {"transitionId": "31", "transitionName": "Ready for review", "statusId": "10004", "statusName": "In Review"}
  },
  "never": [{"transitionId": "41", "transitionName": "Done", "reason": "only QA closes an item"}],
  "linkType": "Blocks"
}
JSON
  exit 0
fi
WORKTREE_ROOT="$(git rev-parse --show-toplevel)"
# --git-common-dir points at the MAIN checkout's .git even from a linked worktree
GIT_COMMON_DIR="$(cd "$WORKTREE_ROOT" && cd "$(git rev-parse --git-common-dir)" && pwd)"
MAIN_CHECKOUT="$(dirname "$GIT_COMMON_DIR")"
cd "$WORKTREE_ROOT"
[ "$MAIN_CHECKOUT" = "$WORKTREE_ROOT" ] && { echo "run from a linked worktree, not the main checkout" >&2; exit 1; }
# symlink gitignored env from "$MAIN_CHECKOUT" (skip missing, never overwrite) …
# install deps at the worktree root …
# regenerate derived code lazily by target arg (default all) …
```

## Step 6 — Verify

- `bash -n scripts/bootstrap-worktree.sh`; run `shellcheck` if it's available.
- If the script emits a contract, prove it parses: `bash scripts/bootstrap-worktree.sh --print-verify-contract | node -e "JSON.parse(require('fs').readFileSync(0,'utf8'))"`. Run it from the main checkout too — the flag must answer before the guard, not be refused by it. Prove `--print-jira-contract` the same way where Step 3.6 emitted one, and confirm its JSON carries no `cloudId`.
- **Dry-run the logic without a slow real install:** shim the package manager onto `PATH` (a stub that just echoes its args), run the script, and confirm — env symlinks point at the main checkout, missing files are skipped, a re-run keeps existing files, target selection works, and it refuses to run from the main checkout.
- Optionally offer a real run to confirm install + codegen actually succeed.

## Step 6.5 — Map the main features

`/my-command:verify` and `/my-command:task` Step 2.6 hand these files to the verifier, so each one has to work as written.

**Skip the map, and say why in the report and the PR,** when there is no app to boot, when the app does not come up after a repair, or when the app has a UI and this device has no browser to drive it (`my-command-tools doctor` reports no `playwright.installed`, and no T3 Code preview tools are loaded). A file nobody followed is never committed.

**With a map already there,** leave its files alone and add only the features it lacks.

1. **Start the app for real.** Run `bash scripts/bootstrap-worktree.sh` in this worktree (not under `--here`). Set up throwaway local data, because driving the pages writes to it, then `my-command-tools app start` with any exports in the same call. Use made-up local values. Never read or edit a `.env` file, and never commit a secret.
2. **Draft the index and one file per confirmed feature** from the code, in the shape below. When `docs/` is an okq bundle, so its files open with `type:` frontmatter, give the index and every map file the same frontmatter, and run `okq --bundle docs index` and `okq --bundle docs validate` before committing.
3. **Follow each file in the running app** and correct it. Use the browser session name `my-command-tools browser session --round 1` prints, or T3 Code's preview tools; an app with no UI is followed with `curl`. Check every viewport the file names, phone width included where people use the feature on a phone.
4. **Follow each file a second time, literally, on fresh data,** doing only what it says. The first pass misses steps you filled in from memory. Repeat until a pass corrects nothing. If the boot command changes later, start the app and follow the files again.
5. **Say what was not checked.** What cannot be exercised locally, such as a real third-party sign-in, goes under **Gotchas** as **Not checked**, with the reason. Never guess it.
6. **Clean up on every path:** `my-command-tools app stop`, close the browser session by name, and remove the throwaway data.
7. **Point agents at it.** Add one line to `AGENTS.md` (or `CLAUDE.md`, whichever the repo uses): before verifying a change, read `docs/verify/features/README.md` and the matching file, and update that file in the same PR when the feature changes.

`docs/verify/features/README.md`, the index:

```markdown
# Feature map

How to reach, drive and prove each feature in the running app. Read the matching file before you verify a change, and update it in the same PR when the feature changes.

| Feature | File | Start at |
| --- | --- | --- |
| Clients | [clients.md](clients.md) | `/clients` |

Each file has the same five parts: **What it is**, **Reach it**, **Drive it**, **Proof**, **Gotchas**.

## Start the app

<throwaway data, the exports it needs, the start command, what proves every server is up, and the cleanup>

## Conventions

- Locators are written as Playwright's `role=button[name="Save"]`, from the page's own accessible names.
- Phone width is 390 x 844. Desktop is 1280 x 800.
```

`docs/verify/features/<feature>.md`, one per feature:

```markdown
# Clients

## What it is

<one or two sentences, then its pages, API routes and source paths, which is what a change is matched against>

## Reach it

<how a person gets there, from the navigation or a link>

## Drive it

<numbered steps with stable locators or routes, and the viewport sizes that matter>

## Proof

<the visible result that shows each step worked>

## Gotchas

- <a trap, and the way round it>
- **Not checked:** <what, and why>
```

Keep each file near 50 lines. Shared setup lives in the index and nowhere else.

## Step 7 — Changelog, then /my-command:clean and /my-command:pr

- If the repo tracks a changelog, add an entry.
- Commit only the files you created: `my-command-tools commit --message <text> <path> [<path>...]`, or `--message-file <absolute path>` for a multi-line message written out with `Write` — never a heredoc on stdin, which a `PreToolUse` gate refuses. Staging is always explicit — the verb refuses whole-tree staging — so nothing you didn't author comes along. Invoking this command is standing permission to commit on this branch (never on `main`).
  - <!-- include: shared/signing-retry.md -->`1Password: failed to fill whole buffer` with `fatal: failed to write commit object` is an unapproved signing prompt, not a repository problem: the commit did not happen and the tree is untouched. Retry the same commit once after the prompt is approved. Never rewrite the commit, pass `--no-gpg-sign`, or change the repo's signing configuration to get around it.<!-- /include -->
- Run **`/my-command:clean`**, commit any edits it makes (it deliberately leaves them uncommitted for the invoker — that's you — and `/my-command:pr` never commits), then **`/my-command:pr`** (`/my-command:pr --draft` if `--draft`/`-d`).
- **Tear the worktree down yourself** if Step 1 created one; `/my-command:pr` skips teardown for a worktree its session didn't create. <!-- include: shared/worktree-ownership.md -->**Remove a worktree through the same mechanism that created it.** One created by `git worktree add` or `my-command-tools worktree begin` is not owned by the session worktree tool merely because the session later entered it via `EnterWorktree({path})` — `ExitWorktree` refuses to remove it. Step back out with `action: "keep"`, then run `my-command-tools worktree end --branch <branch>` from outside the worktree; it re-verifies the branch reached origin before removing, so push rather than forcing if it refuses. If it refuses uncommitted changes, commit and push the ones that belong to the work, or leave the worktree and report its path. After either push, run `my-command-tools evidence <branch>` so the PR's evidence stays on its head. If it refuses because another live session still holds the worktree, stop and report the path as left in place — never force past a live lock. **Whatever removes the worktree, stop the processes rooted in it first.** `worktree end` does this itself, and `ExitWorktree` does not: a dev server or watcher started inside a worktree outlives the directory, and where the repo symlinks shared state into each worktree, a survivor writing through the dangling path can empty the shared store (ADR 0027). Run `my-command-tools worktree reap --path <worktree path>` immediately before `ExitWorktree({action: "remove"})`, and pass `--no-reap` to `end` only when a survivor is deliberate.<!-- /include --> Here that branch is `chore/worktree-bootstrap`, or the numbered name Step 1 used.

## Notes

- One-time per repo. If a bootstrap already exists, **update** it rather than scaffolding a new one — inspect it first. Running this again is how an older repo gets a feature map.
- Keep this command device- and project-agnostic: everything project-specific comes from detection + the interview, never hardcoded here.
- Report the branch up front and the PR number/URL at the end. <!-- include: shared/text-only-turn.md -->Deliver that report in this run's **closing turn** — the terminal step below — rather than alongside the tool call that precedes it.<!-- /include -->

## Close the run in a text-only turn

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
