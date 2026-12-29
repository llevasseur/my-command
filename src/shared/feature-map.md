**A repo with `docs/verify/features/README.md` has a feature map:** an index, plus one file per main feature that says how to reach it, drive it and prove it works. Use it like this:

1. **Read the index before booting, then pick every file whose feature the change touches.** Match the changed files against the source paths under each file's **What it is**, and the changed routes against the index's **Start at** column. A shared module counts for each feature the change can affect through it.
2. **Boot the way the index's *Start the app* section says.** Shell exports do not carry over to the next call, so put them in the same call as `my-command-tools app start`. Run its setup only against services on this machine, and run its cleanup after `app stop` on every exit path.
3. **Give the verifier the absolute paths of the index and the picked files,** not their text. When no file matches, give it the index alone and say so in the report. Name the map files this branch added or changed, and ask it to follow each of those literally, in order.
4. **The criteria decide the verdict, and the map only says how to get there.** A map step the app no longer matches comes back as a `map: <file> | <what differs>` line. When this branch caused the difference, correct the file, commit it, and have the verifier follow it once more. When it did not, name it in the report and leave the file alone.

**Without a map nothing changes.** Only when the app was booted, add at most one line to the report suggesting `/task-bootstrap`.
