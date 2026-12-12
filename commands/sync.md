---
description: Update the locally-installed MyCommand commands to the latest version on GitHub
argument-hint: "[--check]"
allowed-tools: Bash(git:*), Bash(readlink:*), Bash(ls:*), Bash(bash:*), Bash(claude:*), Bash(my-command-tools:*)
---

Update this device's MyCommand commands to the latest version from the GitHub repo.

`--check` (from $ARGUMENTS): report whether the local copy is behind, but don't change anything.

<!-- include-block: shared/step-marker.md -->
**Open the first message of each step with `STEP <n>/<N>`.** Copy `<n>` from the `## Step` heading as written (`1.5` stays `1.5`, and `0` stays `0`). `<N>` is the number of `## Step` headings in this command. A command with no `## Step` headings writes no marker.
Every step you enter gets its marker, a fractional one such as `2.5` included. Write it once per entry, including a re-entry after a correction, and still name the step in prose.
<!-- /include-block -->

## How the commands are installed here

These commands are installed one of three ways; detect which and act accordingly. Inspect `~/.claude/commands/sync.md`:

- **Symlink** → the git-synced personal install (the normal case). The link points into a local clone of the repo; updating means pulling that clone.
- **A real file** → a marketplace-synced personal copy. Update the marketplace checkout, then install its published namespaced commands locally as bare commands using the steps below.
- **Not present** → the commands are installed as the plugin (`/my-command:*`), which auto-updates through the marketplace. Run `git`-free: `claude plugin marketplace update my-command`, then remind me to `/reload-plugins`. Stop.

## Steps (symlink / git-synced install)

1. Locate the clone with `my-command-tools doctor` and read `checkout.root` — the verb resolves it from its own installed path, so this works regardless of where the repo was cloned. Take `REPO` to be that value and spell it literally in the calls below. Do **not** derive it in the shell: `$(cd "$(dirname "$(readlink -f …)")/../.." && pwd)` nests three command substitutions around a read-only probe, which is a shape the harness refuses. The same result also carries `checkout.behind`, so step 2's comparison is already answered if a fetch has happened recently.
2. `git -C "$REPO" fetch origin` — as its **own** Bash call, not chained with `&&` into the
   comparison: a fetch may require approval, and folding it into a compound command escalates
   approval to the whole chain and costs a turn plus a retry. Then compare local `HEAD` to
   `origin/<default-branch>`.
   - If already up to date, say so and stop.
   - For `--check`, report how many commits behind (with `git -C "$REPO" log HEAD..origin/<branch> --oneline`) and stop without pulling.
3. Before pulling, check the clone is clean: `my-command-tools state --cwd "$REPO"` — both `changes.tracked` and `changes.untracked` must be empty. If there are local edits (you may be the author mid-change), report them and stop — never discard local work.
4. `git -C "$REPO" pull --ff-only`. If it can't fast-forward (diverged), report and stop rather than merging.
5. Re-link so any newly added commands get picked up, and so the workflow gates are registered against the pulled versions: `bash "$REPO/scripts/install-personal.sh"`. Existing commands are symlinks, so they already reflect the pulled files. Pass `--no-hooks` only if I ask you to leave `settings.json` alone.
   - The installer may **refuse** rather than replace a real `~/.claude/my-command/hooks` directory holding files this repo does not ship. That refusal names the files; relay it and stop rather than deleting them.
6. Confirm the shared toolkit came along **and that the gates are armed**: `my-command-tools doctor`. The commands call it for their git plumbing, so a sync that updated the Markdown but left the toolkit stale or unresolvable is a half-sync. Report `resolvedBy` and `version`.
   - **Read `hooks.armed` and report it either way — never assume the registration landed.** Command files reach a device by paths that do not run the installer, so the gates can be pulled and still never execute; that is exactly how they spent their first week inert. On `hooks.armed: false`, say so as a **failure of this sync**, quote `hooks.reason`, and run `hooks.hint`. On `hooks.armed: true` with `hooks.link.pointsAtCheckout: false`, say the gates run from a copy `git pull` does not update. `hooks.disabledByEnv: true` means `MY_COMMAND_HOOKS` is turning them off on purpose — report it, and change nothing.
7. Report: the commits pulled (`git log <old>..<new> --oneline`) and which commands were added, changed, or removed. Note that a command you already invoked this session may be cached — restart the session if it still looks stale.

## Steps (real file / marketplace-synced personal install)

1. Ensure the marketplace is registered. If `~/.claude/plugins/marketplaces/my-command` does not exist, run `claude plugin marketplace add llevasseur/my-command`.
2. Run `claude plugin marketplace update my-command` so the local marketplace checkout contains the latest published command Markdown.
   - For `--check`, run the marketplace update check supported by the installed Claude CLI if available. If the CLI cannot check without updating, report that limitation and stop without changing the personal commands.
3. Verify `~/.claude/plugins/marketplaces/my-command/scripts/install-marketplace-personal.sh` exists. If it does not, report that this marketplace version does not support personal sync and stop.
4. Run `bash ~/.claude/plugins/marketplaces/my-command/scripts/install-marketplace-personal.sh`. It copies the marketplace's generated `commands/*.md` into `~/.claude/commands/` and converts references from `/my-command:*` to bare `/*` commands while preserving filenames.
5. Confirm the shared toolkit is reachable afterwards: `my-command-tools doctor`; report `resolvedBy` and `version`.
6. Report which personal command files were updated. Note that a command already invoked in this session may be cached — restart the session if it still looks stale.

## Notes

- Step 6 closes the run whichever install path ran. <!-- include: shared/text-only-turn.md -->Deliver that report in this run's **closing turn** — the terminal step below — rather than alongside the tool call that precedes it.<!-- /include -->
- This command only consumes updates. Publishing a change is the maintainer flow: edit `src/commands/`, run `scripts/build-plugin.sh`, commit, push.
- Never force, reset, or stash the clone's working tree.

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
