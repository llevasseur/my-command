### The handoff note

An agent that takes over a branch gets this note and the branch, and none of the earlier conversation. Keep the note under 60 lines, with these headings in this order. Write `none` under an empty one and `not known` for a missing fact. Never guess one.

- **Where:** the branch, the worktree's absolute path, the base, the merge target, the PR's number and URL, and who removes the worktree.
- **Asked:** the criteria word for word, or the path of the file that holds them, and the paths this work must not touch.
- **Built, and why:** what changed, by file, and each decision with its reason, including an approach that was tried and dropped.
- **Proved:** each check that ran, its result, and the commit it ran on, taken from the command's output. Then what was not run.
- **Open:** what is left to do, known gaps, and each finding already rejected, with its reason.

Three rules go with it:

- **One owner at a time.** Whoever sends the note makes no edit, commit or push on that branch until the receiver has returned.
- **A check covers only the commit it ran on.** The receiver reports what it ran on the final commit apart from what the note says ran earlier.
- **The branch wins.** The note is a starting point. Where it and the code disagree, go by the code and say so in the report.
