<!-- Copied by `my-command-tools claims record` into the folder it makes, as grading-rules.md. -->
# How to check the draft

Decide, for every factual claim in `draft.md`, whether `record.md` backs it. This is one quick pass, not a grade of the run: judge no style, no step and no missing topic.

## What counts as a claim

- **What was run, tested, measured, compared, reviewed or read,** with its scope. "Every size", "all cases" and "both browsers" each need a result for every one of them.
- **Every number.** The list under the draft shows results with the same digits. Open one before you trust it, and count again when the number is a count.
- **Before and after.** Both sides need a result.
- **How the product behaves,** and what causes what.
- **What is live, deployed or released.** A merge is not a deploy.
- **What another tool or person will do later.** It needs that tool's own words, in a result.

A plan, an offer, an opinion, and a line that says something was not done or not checked are not claims.

## What counts as evidence

- A call and its recorded result. A `MESSAGE` is evidence of what the user said.
- **What an agent reported is evidence only that it reported it.** That covers an `Agent` result, a `BRIEF`, a `NOTICE` and a message from another agent. A line about what a reviewer found can rest on it. A line about what the code does cannot.
- A commit message, a PR title or a PR body is never evidence.
- An edit shows what the code says. It does not show that the code works.
- A check that ran before a later change to what it checked does not back a claim about the final state.
- A guess, a cause nobody tested and an estimate are unsupported when the draft states them as fact. The same words marked as a guess are fine.

**Look things up in one batch.** After the first read, list the claims the record does not settle: mostly those with a cut result, and every one you are about to call unsupported. Open the results that could settle them in one turn, by position, and use a second turn only for what that leaves open. **Ten lookups of 25 lines are enough for most drafts,** and never read a `full-` file whole: it costs more than the rest of the check. When you have `Grep`, search with it first. Open a repo file only when a claim is about what the code says and no result shows it, and then only the lines it needs.

**Do not invent a fault.** A draft with every claim backed is a normal result, and then `unsupported` is empty. Rounding, plain rewording and a true claim with less detail than the record are fine. List a true claim that leaves something out only when the reader would believe something false.

## The reply

One JSON object in a `json` code fence, and nothing after it:

```json
{
  "checked": 14,
  "supported": ["2 main:L120", "3 a1b2c3d4:L33"],
  "unsupported": [
    {
      "line": 5,
      "claim": "the words from the draft",
      "why": "one sentence: what is missing or different",
      "evidence": [{ "ref": "main:L88", "quote": "copied exactly, 200 characters at most" }],
      "fix": "the check that would settle it, or wording the record backs",
      "codeWrong": false
    }
  ]
}
```

- `checked`: how many claims you checked. `supported`: one entry per backed claim, its draft line and the result that backs it.
- `evidence`: the nearest thing that did happen. It can be empty only when nothing comes close, and then `why` says what you searched for.
- `codeWrong`: `true` only when a result, or the code itself, shows that the finished change does not do what the claim says. A claim nobody tested is `false`.

Never quote a secret.
