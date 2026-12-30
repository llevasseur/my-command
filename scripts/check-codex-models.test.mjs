import assert from 'node:assert/strict';
import { test } from 'node:test';
import { familyProblems, familyTable } from './check-codex-models.mjs';

const spec = (finisher = 'newest Luna') => `# Spec

## Codex model families

| Job | Codex skills | Model |
|---|---|---|
| finisher | \`$task\` | ${finisher} |
| verifier | \`$task\`, \`$verify\` | newest Terra |
| reviewer | \`$review\` | inherit |

## Next
`;
const RULE = '## Agent models on Codex\n\nPick it.\n\n';
const task = `${RULE}## Steps\n\n**The** the finisher runs on the newest Luna. the\n  verifier runs on the newest Terra.\n`;
const verify = `${RULE}## Steps\n\nthe verifier runs on the newest Terra.\n`;
const skills = (over = {}) => new Map(Object.entries({ task, verify, review: 'Review it.\n', ...over }));

test('matching families pass, across a line wrap', () => {
  assert.deepEqual(familyProblems(spec(), skills()), []);
});

test('the table is read by job, skill and family', () => {
  assert.deepEqual(familyTable(spec())[1], { job: 'verifier', skills: ['task', 'verify'], family: 'Terra' });
  assert.equal(familyTable(spec())[2].family, null);
});

test('a family changed on either side fails', () => {
  assert.match(familyProblems(spec('newest Sol'), skills()).join(), /finisher on Luna, but .* says Sol/);
  const swapped = skills({ verify: verify.replace('Terra', 'Luna') });
  assert.match(familyProblems(spec(), swapped).join(), /verifier on Luna, but .* says Terra/);
});

test('a job that lost its family, or gained one the table does not give it, fails', () => {
  const lost = skills({ verify: 'Spawn the verifier.\n' });
  assert.match(familyProblems(spec(), lost).join(), /no longer says the verifier runs on the newest Terra/);
  const gained = skills({ review: `${RULE}the reviewer runs on the newest Luna.\n` });
  assert.match(familyProblems(spec(), gained).join(), /reviewer on Luna, but .* says nothing/);
});

test('a version fails in a skill and in the table', () => {
  assert.match(familyProblems(spec(), skills({ review: 'Use gpt-6-luna.\n' })).join(), /names the model gpt-6-luna/);
  assert.throws(() => familyTable(spec('gpt-6-luna')), /with no version/);
});

test('the picking rule is present and identical wherever a family is named', () => {
  const missing = skills({ verify: verify.replace(RULE, '') });
  assert.match(familyProblems(spec(), missing).join(), /without the "## Agent models on Codex" section/);
  const drifted = skills({ verify: verify.replace('Pick it.', 'Pick one.') });
  assert.match(familyProblems(spec(), drifted).join(), /differs between task, verify/);
});
