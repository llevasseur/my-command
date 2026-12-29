**A report's claims are checked once, by an agent that took no part.** It did not write, prepare or review the change, and it reads a record of what the run's calls returned.

1. `my-command-tools claims record` makes a private folder and prints its `dir` and a `brief`. Give it `--report <draft file>` for this run, which it removes from the claims folder once recorded, or `--unit <agent id>` for a run this session dispatched.
2. Dispatch one fresh `Agent` with `subagent_type: "mycommand-grader"` and that `brief` word for word. Add no opinion, summary or hint.
3. For each item under `unsupported`, run the check that settles it, take the claim out, or reword it to what the record shows. A guess is marked as a guess. This is the only round: afterwards the report gains nothing but the results of those checks.
4. **`codeWrong: true` says the change itself is wrong.** Open the quoted evidence first. When it holds, the report says so near the top, in plain words.
5. `my-command-tools claims end --dir <dir>` deletes the folder.

The report says how many claims were checked and how many were corrected. **When the check cannot run** (no `Agent` tool, no `mycommand-grader` installed, a verb that refuses, no JSON in the reply), it says the claims were not checked, and why. The check never blocks or undoes a merge.
