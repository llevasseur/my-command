<!-- Printed by `my-command-tools section unit-checks`; part of every command that names it. -->
### Check dispatched units without holding a wave

A unit run with `--defer-checks` returns once its PR is merged and pulled, or is open, and says its claims and its deploy are not checked yet. This run checks them. **A dependent unit needs the merge, not the checks, so no wave waits for them.**

#### Beside each wave

1. On collecting a wave, run `my-command-tools claims record --unit <agent id>` for each unit that changed something, with the id its `Agent` call gave. Without the id, pass text that only its brief holds, such as its worktree path. A `/work` unit also lists the units it did not check itself: record those too.
2. **Send the checkers' `Agent` calls in the same turn as the next wave's units.** They do not count against `--parallel`.
3. Before composing each wave, read each merged unit whose deploy has no final result yet: `my-command-tools deploy-check --pr <number> --limit 0`. It reads once and waits for nothing. Leave a `running` one for the next wave. **Read what it took for the deploy:** when `matched` names something else, that deploy is not checked.

<!-- include-block: shared/claim-check.md -->
**A report's claims are checked once, by an agent that took no part.** It did not write, prepare or review the change, and it reads a record of what the run's calls returned.

1. `my-command-tools claims record` makes a private folder and prints its `dir` and a `brief`. Give it `--report <draft file>` for this run, which it removes from the claims folder once recorded, or `--unit <agent id>` for a run this session dispatched.
2. Dispatch one fresh `Agent` with `subagent_type: "mycommand-grader"` and that `brief` word for word. Add no opinion, summary or hint.
3. For each item under `unsupported`, run the check that settles it, take the claim out, or reword it to what the record shows. A guess is marked as a guess. This is the only round: afterwards the report gains nothing but the results of those checks.
4. **`codeWrong: true` says the change itself is wrong.** Open the quoted evidence first. When it holds, the report says so near the top, in plain words.
5. `my-command-tools claims end --dir <dir>` deletes the folder.

The report says how many claims were checked and how many were corrected. **When the check cannot run** (no `Agent` tool, no `mycommand-grader` installed, a verb that refuses, no JSON in the reply), it says the claims were not checked, and why. The check never blocks or undoes a merge.
<!-- /include-block -->

Here the report is the unit's. A claim that is only unsupported holds nothing: correct it in this run's report.

#### When a check fails

A unit is **broken** when a `codeWrong` claim holds, or its deploy `failed`. A `failedStep` that is not the deploy, such as a notification sent after it, does not break the unit: report what failed, and that the deploy itself is not confirmed.

1. **Hold every unit not yet started that depends on it**, directly or through another unit. Leave running units alone. Never hold an independent one.
2. **Dispatch one fix unit** beside the next wave, on its own branch and worktree cut from the merge target, with the same `--into`:

   ```text
   /god --worktree <path> --defer-checks --base <merge target> --into <merge target> Reproduce this first: <the claim>. Evidence: <the quote, and what it shows>. If you can't reproduce it, change nothing and report that. Otherwise fix the cause, and add a test that fails without the fix.
   ```

   - A unit whose PR is still open is fixed on its own branch instead: `/fb --target <its branch> --worktree <path> --defer-checks`, with the same criteria.
   - **A deploy gets a fix unit only when the code broke it.** A missing secret, a permission or an outage is mine to fix: name the failed step, and keep its dependents held.
   - The fix unit cannot reproduce the problem → correct the claim, and release the held units.
3. **Bring the merged fix up the chain, in dependency order.** Never write to a branch while its own unit still works on it: take it when that unit returns.
   - A dependent branch with an open PR → `/mc -t <branch>`, then wait for that PR's checks.
   - Units that already merged on top of the broken code → one `my-command-tools verify --cwd <main checkout>` on the fixed merge target covers them all.
4. **Release the held units once the fix has landed.** After a merged fix, cut them from the fixed merge target. After a fix on an open PR, nothing merges: release them once that branch is pushed, cut from it as a stacked unit is.
5. **One fix attempt per broken unit.** When the fix does not land, `/mc` needs a human, or the checks fail on the fixed target, keep the dependents held and report why.

#### At the end

1. Send the checkers still owed in one turn. Then run `my-command-tools deploy-check --pr <number>` for each merged unit with no final result, with `timeout: 400000`. It stops five minutes after that unit's merge. A broken unit found here still gets its one fix, and the units it held still start.
2. Check this run's own summary the same way, with `--report`, over **only the lines this run adds**. A statement passed on from a checked unit keeps its wording and is not checked twice.
3. Report per unit: claims checked and corrected, or not checked and why; the deploy; any fix and its PR; and each held unit with the reason. Call a change live only when its `deploy-check` said `live: true`.

**When this run was itself given `--defer-checks`,** skip this part. Hand back every unit still unchecked, with its branch, PR and merge commit.
