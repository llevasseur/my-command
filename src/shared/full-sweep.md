**One full sweep per change.** A full sweep is `my-command-tools verify` with no `--only`.

- **While changing code, run only the tests that cover the change:** the test runner on those files, plus the type check where the repo has one. Check a risky change, or a bug that is hard to reproduce, as much as it needs.
- **Reuse a passing sweep while the code it ran on is unchanged.** Note the commit it passed on and name it in the report. Comment-only edits from `/clean` do not call for another before the PR.
- **Once the branch has an open PR, CI does the full run.** After review fixes or a CI repair, run the targeted tests and push. That needs PR checks that run the repo's tests, so read its CI configuration rather than assuming. Where there are none, run one full sweep after the last fix.
