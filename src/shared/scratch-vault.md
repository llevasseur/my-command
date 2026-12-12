### Write into the repo's bundle when it has one

**A repo with a bundle keeps its scratch output there.** Before choosing where the output goes, run `my-command-tools bundle where` once and read it:

- **`vault` is a path** — the repo has one bundle. Write the output to a scratch file first, then file it as one entry with `my-command-tools bundle new <vault> <kind> "<title>" --body-file <file>`, which creates `<kind>/<slug>/index.md` and commits it in the vault's own repo. A file that is not Markdown, such as an HTML page, goes in with `--attach <file>` beside a short Markdown body that says what it is. Report the entry's `path` from the result as where the output landed.
- **`ambiguous` is true** — several bundles match. Keep the default path below and name the matching vaults in the report, so the person can file it with `bundle new` themselves.
- **`vault` is null and nothing is ambiguous** — there is no bundle. Keep the default path below.

An explicit output path the person gave wins over the bundle. Never create or edit an `AGENTS.md`, in the vault or in the repo, to point at it.
