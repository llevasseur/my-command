<!-- Printed by `my-command-tools section`; part of /task. -->

### `--spec`: building from a spec folder

<!-- include-block: shared/workflow-contract.md -->
### The workflow contract

**A repository can ask for a different shape of run, and `my-command-tools workflow` is where it says so.** It prints `contract`, read from `localPath` — a file inside the git common dir, shared by every worktree of the clone and never committed — and otherwise from the repository's own `scripts/bootstrap-worktree.sh --print-workflow-contract`. **A null `contract` means none of this applies** and the run keeps its default shape. A developer who follows a team's workflow alone writes the local file, so nothing about it lands in the team's repository. The fields:

- `spec.dir` — where feature spec folders live, `specs` when unset. A folder is `<spec.dir>/NNN-slug/` holding `spec.md`, usually with `plan.md` and `tasks.md`, written by the team's own spec tooling. These commands read those files; they never generate a spec of their own.
- `branches.model` — `stacked` puts the spec folder on its own branch and cuts the implementation branch from it, with the implementation PR targeting that spec branch. The spec branch is the one `spec.md` names on its `**Feature Branch**:` line, else the folder's name. Merging the spec PR and deleting its branch retargets the implementation PR to the default branch, so implementation can never land first. `single`, or unset, keeps the default.
- `review.format` — `buckets` adds the spec pass to `/review`.

`my-command-tools workflow --spec <dir>` also reports one folder: `clarifications` counts the open `[NEEDS CLARIFICATION]` markers, `tasks` counts `tasks.md` checkboxes, and `branch` with `branchOnOrigin` names the spec branch and whether origin has it.
<!-- /include-block -->

With `--spec <dir>`, run `my-command-tools workflow --spec <dir>` in Step 1, after the todo list and before `worktree begin`:

1. **`spec.exists: false` stops the run.** Name the missing path; never write a spec to fill it.
2. **`spec.clarifications` above zero stops the run.** Name the count and send me to the team's clarify step. Never answer an open clarification yourself.
3. **Under `branches.model: stacked`, the spec branch is the base:** `spec.branch` as `--base` unless `--base` was typed. `branchOnOrigin: false` stops the run. Name this branch `feat/<folder name>`.
4. **The spec is the criteria.** Step 2 builds and Step 2.6 verifies its acceptance scenarios and functional requirements. Typed criteria narrow that scope, never widen it.
5. **`tasks.md` is the plan.** Work open tasks in dependency order; tick each `- [ ]` to `- [x]` in the commit that finishes it.
6. **Spec edits stay on this branch.** Never push to the spec branch.
7. **Step 3 passes `--spec <dir>` to `/pr`**, plus `--base <spec branch>` under `stacked`.
