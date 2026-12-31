// `evidence` — keep a PR's verification artifact attached to the PR's newest commit.
//
// GitHub lists only the head's artifacts, so each later push hides the evidence. `pr` moves it
// for the pushes it makes. This verb is for the others, a merge from the base above all.
import { originSlug } from '../lib/gh.mjs';
import { followHead } from '../lib/pr-artifact.mjs';
import { run as exec } from '../lib/proc.mjs';
import { repoRoot } from '../lib/repo.mjs';

export const usage = `evidence [<pr>]

Attach the PR's \`verification\` artifact to the PR's current head commit, so GitHub still lists
it after later commits. <pr> is a number, branch or URL in this checkout's repository, and defaults
to the current branch's PR. Run it after a push \`pr\` did not make, and before a merge. It moves
only the artifact the PR body's Verification line links.

It uploads nothing and reads the head from GitHub. The verified commit stays named: the document
and the PR body's Verification line say which commit that is, and how far before the head.

\`status\` is \`moved\`, \`unchanged\` when the artifact is on the head already, \`none\` with a
\`reason\` when there is nothing to move, or \`failed\`. A \`warning\` says what could not be done.
Every one of them exits 0: a failed move never blocks a push or a merge, and nothing is posted
anywhere else instead.`;

/** @param {import('../cli.mjs').Ctx} ctx @returns {import('../lib/pr-artifact.mjs').HeadReport} */
export function run(ctx) {
  const cwd = repoRoot(ctx.cwd);
  const target = ctx.positionals[0];
  const slug = originSlug(cwd);
  if (!slug) return { status: 'none', reason: 'the origin remote names no GitHub repository' };
  const named = target?.match(/^https?:\/\/[^/]+\/([^/]+\/[^/]+)\/pull\/\d+/)?.[1];
  if (named && named.toLowerCase() !== `${slug.owner}/${slug.repo}`.toLowerCase()) {
    return { status: 'none', reason: `the PR is in ${named}, and this checkout is ${slug.owner}/${slug.repo}` };
  }

  const args = ['pr', 'view', ...(target ? [target] : []), '--json', 'number,url,state,body'];
  const r = exec('gh', args, { cwd });
  if (!r.ok) {
    if (/no pull requests? found/i.test(r.stderr)) return { status: 'none', reason: 'no pull request was found' };
    const why = r.stderr.split('\n').find(Boolean) ?? `exit ${r.code}`;
    return { status: 'failed', warning: `could not read the PR: ${why}` };
  }
  /** @type {{number: number, url: string, state: string, body?: string}} */
  let pr;
  try {
    pr = JSON.parse(r.stdout);
  } catch {
    return { status: 'failed', warning: 'could not read the PR: the answer was not JSON' };
  }
  if (pr.state !== 'OPEN') return { status: 'none', reason: `the PR is ${pr.state.toLowerCase()}` };
  return followHead(cwd, slug, { number: pr.number, url: pr.url, body: pr.body ?? '' });
}
