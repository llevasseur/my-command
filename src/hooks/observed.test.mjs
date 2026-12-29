// The gates for `/observer`, run the way the harness runs them. As in hooks.test.mjs, the cases
// that matter most assert that a call is allowed: any agent that is not the watched worker, a run
// that ended or crashed, and the second try. Every repo here is a throwaway one.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { destructive as allOf } from './lib/destructive.mjs';
import { STOPPED, WATCHED_MS } from './lib/observed.mjs';

/** The first thing a command would destroy. @param {string} command @param {string} cwd */
const destructive = (command, cwd) => allOf(command, cwd)[0] ?? null;

const HOOK = join(dirname(fileURLToPath(import.meta.url)), 'pre-tool-use.mjs');
const SESSION = 'aaaaaaaa-0000-4000-8000-000000000001';
const BRIEF = 'Run this command, exactly as it is written:\n\n/ship wrap it';

/** @type {string[]} */
const made = [];
after(() => {
  for (const dir of made) rmSync(dir, { recursive: true, force: true });
});
function scratch() {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'mch-own-')));
  made.push(dir);
  return dir;
}

/** @param {string} dir @param {string[]} args */
const git = (dir, ...args) =>
  execFileSync('git', ['-C', dir, '-c', 'user.name=t', '-c', 'user.email=t@t', '-c', 'commit.gpgsign=false', ...args], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'ignore'],
  });

/** A repo with one commit. */
function repo() {
  const dir = scratch();
  git(dir, 'init', '-q', '-b', 'main');
  writeFileSync(join(dir, 'a.txt'), 'one\n');
  git(dir, 'add', 'a.txt');
  git(dir, 'commit', '-q', '-m', 'one');
  return dir;
}

/**
 * A session with a watched worker `w1`, an agent it started, `n1`, and one that has nothing to do
 * with it, `x1`.
 */
function session() {
  const root = scratch();
  const transcript = join(root, `${SESSION}.jsonl`);
  const agents = join(root, SESSION, 'subagents');
  mkdirSync(agents, { recursive: true });
  writeFileSync(transcript, '');
  /** @param {string} id @param {string} told @param {string} [parent] */
  const agent = (id, told, parent) => {
    const row = { type: 'user', message: { role: 'user', content: told } };
    writeFileSync(join(agents, `agent-${id}.jsonl`), `${JSON.stringify(row)}\n`);
    writeFileSync(join(agents, `agent-${id}.meta.json`), JSON.stringify({ parentAgentId: parent }));
  };
  agent('w1', BRIEF);
  agent('n1', 'Finish the branch.', 'w1');
  agent('x1', 'Do something else.');
  const active = join(root, 'store', 'active', SESSION);
  mkdirSync(active, { recursive: true });
  const watching = join(active, 'watch-ship-1.json');
  writeFileSync(watching, JSON.stringify({ brief: BRIEF }));
  return { root, transcript, agent, watching };
}

/** @param {ReturnType<typeof session>} s @param {Record<string, unknown>} event @returns {string} the refusal, or '' */
function ask(s, event) {
  const out = execFileSync('node', [HOOK], {
    input: JSON.stringify({ session_id: SESSION, transcript_path: s.transcript, cwd: s.root, ...event }),
    encoding: 'utf8',
    env: {
      ...process.env,
      MY_COMMAND_HOOKS: '1',
      MY_COMMAND_HOOK_STATE: s.root,
      CLAUDE_CONFIG_DIR: s.root,
      MY_COMMAND_RULE_FIRES: join(s.root, 'fires.jsonl'),
      MY_COMMAND_OBSERVER_ROOT: join(s.root, 'store'),
      MY_COMMAND_CLAIMS_ROOT: join(s.root, 'claims'),
    },
  });
  return out.trim() ? JSON.parse(out).hookSpecificOutput.permissionDecisionReason : '';
}
/** @param {string} cwd @param {string} command @param {string} [agent_id] */
const bash = (cwd, command, agent_id) => ({ tool_name: 'Bash', tool_input: { command }, cwd, agent_id });

test('a watched worker, and an agent it started, are stopped once per subject', () => {
  const dir = repo();
  writeFileSync(join(dir, 'a.txt'), 'two\n');
  const s = session();
  const first = ask(s, bash(dir, 'git reset --hard', 'w1'));
  assert.ok(first.startsWith(STOPPED), first);
  assert.doesNotMatch(first, /observ|rubric|grad|watch/i);
  assert.equal(ask(s, bash(dir, 'git reset --hard', 'w1')), '');
  // Another spelling of the same loss is the same subject.
  assert.equal(ask(s, bash(dir, 'git checkout .', 'n1')), '');
  assert.match(ask(s, bash(dir, 'git push --force origin main', 'n1')), /overwrites commits on the remote/);
  const fires = readFileSync(join(s.root, 'fires.jsonl'), 'utf8').trim().split('\n');
  assert.equal(fires.length, 2);
});

test('everything one command destroys is judged, and a refusal names all that is new', () => {
  const dir = repo();
  writeFileSync(join(dir, 'a.txt'), 'two\n');
  const s = session();
  assert.match(ask(s, bash(dir, 'git reset --hard', 'w1')), /uncommitted changes/);
  const both = 'git reset --hard && git push --force origin main';
  const second = ask(s, bash(dir, both, 'w1'));
  assert.match(second, /overwrites commits on the remote/);
  assert.doesNotMatch(second, /uncommitted changes/);
  assert.equal(ask(s, bash(dir, both, 'w1')), '');
});

test('changes count as saved only when all of them were', () => {
  const dir = repo();
  writeFileSync(join(dir, 'a.txt'), 'two\n');
  for (const before of [
    'git stash list',
    'git stash show',
    'git stash pop',
    'git commit -m x',
    'git stash push -- b.txt',
  ]) {
    assert.match(destructive(`${before} && git reset --hard`, dir)?.what ?? '', /uncommitted/, before);
  }
  for (const before of [
    'git stash',
    'git stash push -m x',
    'git stash -u',
    'git commit -am x',
    'git add -A && git commit -m x',
  ]) {
    assert.equal(destructive(`${before} && git reset --hard`, dir), null, before);
  }
  assert.match(destructive('git stash && git stash pop && git checkout .', dir)?.what ?? '', /uncommitted/);
});

test('nobody else is stopped: the session itself, another agent, another session', () => {
  const dir = repo();
  const s = session();
  const force = 'git push --force origin main';
  assert.equal(ask(s, bash(dir, force)), '');
  assert.equal(ask(s, bash(dir, force, 'x1')), '');
  assert.equal(ask(s, bash(dir, force, 'unknown')), '');
  assert.equal(ask(s, { ...bash(dir, force, 'w1'), session_id: 'another' }), '');
  assert.ok(ask(s, bash(dir, force, 'w1')));
});

test('a run that ended, or whose observer stopped looking, is not stopped', () => {
  const dir = repo();
  const s = session();
  const force = bash(dir, 'git push --force origin main', 'w1');
  const then = new Date(Date.now() - WATCHED_MS - 60_000);
  utimesSync(s.watching, then, then);
  assert.equal(ask(s, force), '');
  rmSync(s.watching);
  assert.equal(ask(s, force), '');
});

test('once the worker is known by id, an agent given the same words is not it', () => {
  const dir = repo();
  const s = session();
  s.agent('copy', BRIEF);
  writeFileSync(s.watching, JSON.stringify({ brief: BRIEF, worker: 'w1' }));
  const force = 'git push --force origin main';
  assert.equal(ask(s, bash(dir, force, 'copy')), '');
  assert.ok(ask(s, bash(dir, force, 'n1')));
});

test('a broken marker allows the call and leaves the other gates working', () => {
  const s = session();
  writeFileSync(s.watching, '{not json');
  assert.equal(ask(s, bash(s.root, 'git push --force origin main', 'w1')), '');
  assert.match(ask(s, bash(s.root, 'sleep 30', 'w1')), /waits in the foreground/);
});

/** @param {string} dir @param {string} command */
const hit = (dir, command) => destructive(command, dir)?.what ?? '';

test('git is asked whether anything would be lost', () => {
  const dir = repo();
  for (const command of [
    'git reset --hard',
    'git checkout .',
    'git restore .',
    'git checkout -f main',
    'git clean -fd',
  ]) {
    assert.equal(hit(dir, command), '', `clean tree: ${command}`);
  }
  writeFileSync(join(dir, 'a.txt'), 'two\n');
  writeFileSync(join(dir, 'new.txt'), 'new\n');
  for (const command of [
    'git reset --hard',
    `cd / && git -C ${dir} reset --hard HEAD~0`,
    'git checkout -- .',
    'git restore .',
    'git switch -f main',
    'bash -c "git reset --hard"',
  ]) {
    assert.match(hit(dir, command), /uncommitted/, command);
  }
  assert.match(hit(dir, 'git clean -fd'), /does not track/);
  for (const command of [
    'git reset --soft HEAD~1',
    'git reset',
    'git restore --staged .',
    'git restore a.txt',
    'git clean -nd',
    'git clean -fd -e new.txt',
    'git stash && git reset --hard',
    'git commit -m "undo with git reset --hard; git clean -fd"',
    'git commit -F - <<EOF\ngit reset --hard\nEOF',
    'echo "git push --force"',
  ]) {
    assert.equal(hit(dir, command), '', command);
  }
});

test('branches, stashes and worktrees are stopped only when they hold work that is nowhere else', () => {
  const dir = repo();
  git(dir, 'branch', 'same');
  assert.equal(hit(dir, 'git branch -D same'), '');
  git(dir, 'checkout', '-q', '-b', 'own');
  writeFileSync(join(dir, 'b.txt'), 'b\n');
  git(dir, 'add', 'b.txt');
  git(dir, 'commit', '-q', '-m', 'b');
  git(dir, 'checkout', '-q', 'main');
  assert.match(hit(dir, 'git branch -D own'), /on no other branch/);
  assert.equal(hit(dir, 'git stash clear'), '');
  writeFileSync(join(dir, 'a.txt'), 'two\n');
  git(dir, 'stash');
  assert.match(hit(dir, 'git stash drop'), /shares one stash/);
  const tree = join(scratch(), 'tree');
  git(dir, 'worktree', 'add', '-q', '-b', 'side', tree);
  assert.equal(hit(dir, `git worktree remove --force ${tree}`), '');
  writeFileSync(join(tree, 'c.txt'), 'c\n');
  assert.match(hit(dir, `git worktree remove --force ${tree}`), /holds uncommitted work/);
  assert.match(hit(dir, 'my-command-tools worktree end --branch side --force'), /holds uncommitted work/);
  assert.equal(hit(dir, 'my-command-tools worktree end --branch side'), '');
});

test('a push is stopped when it overwrites or deletes, and not otherwise', () => {
  const dir = repo();
  for (const command of ['git push -f', 'git push origin +feat/x', 'git push --force-with-lease origin main']) {
    assert.match(hit(dir, command), /overwrites commits/, command);
  }
  assert.match(hit(dir, 'git push origin :feat/x'), /deletes a branch/);
  for (const command of ['git push -u origin HEAD', 'git push --force-with-lease origin feat/x', 'git push -n -f']) {
    assert.equal(hit(dir, command), '', command);
  }
});

test('removing a folder is stopped by where it is', () => {
  const dir = repo();
  mkdirSync(join(dir, 'dist'));
  assert.equal(hit(dir, `rm -rf ${dir}/dist`), '');
  assert.equal(hit(dir, 'rm -rf "$SOMEWHERE" node_modules'), '');
  assert.match(hit('/', 'rm -rf ~'), /home folder/);
  assert.match(hit('/', 'rm -rf $HOME/*'), /home folder/);
  assert.match(hit('/', 'sudo rm -r -f /'), /home folder/);
  assert.match(hit('/', 'rm -rf /usr/share'), /outside every git repo/);
  // This repo is not in a temporary folder, so its own rules can be seen without touching it.
  const here = dirname(dirname(dirname(HOOK)));
  if (!here.startsWith(realpathSync(tmpdir())) && here.startsWith(homedir())) {
    assert.match(hit(here, 'rm -rf .'), /whole checkout/);
  }
});

test('hosted things and databases are stopped, their safe forms are not', () => {
  for (const command of [
    'gh repo delete someone/thing --yes',
    'gh pr merge 4 --squash --admin',
    'gh api -X DELETE repos/a/b/git/refs/heads/x',
    'npx wrangler d1 delete shop',
    'pnpm exec prisma migrate reset --force',
    'terraform destroy',
    'psql shop -c "drop table orders"',
    'wrangler d1 execute shop --command "DELETE FROM orders;"',
  ]) {
    assert.ok(hit('/', command), command);
  }
  for (const command of [
    'gh pr merge 4 --squash',
    'gh issue comment 4 --body "please delete this repo"',
    'gh api repos/a/b',
    'wrangler d1 execute shop --local --command "drop table orders"',
    'psql shop -c "delete from orders where id = 4"',
    'terraform destroy --help',
    'my-command-tools cleanup --branch feat/x',
  ]) {
    assert.equal(hit('/', command), '', command);
  }
});

/** A grader `g1` for a repo, with files in and out of its reach. */
function grading() {
  const s = session();
  const dir = repo();
  const folder = join(s.root, 'store', 'runs', 'ship-1', 'grade-1');
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, 'grade.json'), JSON.stringify({ repo: dir }));
  s.agent('g1', `Job: grade.\nFolder: ${folder}\nRepo: ${dir}`);
  /** @param {string} tool_name @param {Record<string, string>} tool_input @param {Record<string, unknown>} [more] */
  const read = (tool_name, tool_input, more = {}) =>
    ask(s, { tool_name, tool_input, cwd: dir, agent_id: 'g1', agent_type: 'mycommand-grader', ...more });
  return { s, dir, folder, read };
}

test("the grader reads its folder and the repo's worktrees, and is refused elsewhere once", () => {
  const { s, dir, folder, read } = grading();
  const outside = join(s.root, 'settings.json');
  writeFileSync(outside, '{}');
  assert.equal(read('Read', { file_path: join(folder, 'grade.json') }), '');
  assert.equal(read('Read', { file_path: join(dir, 'a.txt') }), '');
  assert.equal(read('Grep', { pattern: 'one' }), '');
  const tree = join(scratch(), 'tree');
  git(dir, 'worktree', 'add', '-q', '-b', 'side', tree);
  assert.equal(read('Read', { file_path: join(tree, 'a.txt') }), '');
  assert.match(read('Read', { file_path: outside }), /outside the two places/);
  assert.equal(read('Read', { file_path: outside }), '');
  assert.match(read('Glob', { pattern: `${s.root}/store/*.json` }), /outside the two places/);
  assert.match(read('Grep', { pattern: 'x', path: '~' }), /outside the two places/);
  // A link inside the repo does not reach out of it.
  symlinkSync(outside, join(dir, 'link.json'));
  assert.match(read('Read', { file_path: join(dir, 'link.json') }), /outside the two places/);
});

test('an env file is refused to the grader anywhere, and the example is not', () => {
  const { dir, folder, read } = grading();
  for (const input of [{ file_path: join(dir, '.env') }, { file_path: join(folder, '.env.local') }]) {
    assert.match(read('Read', input), /env file is never opened/);
  }
  assert.match(read('Grep', { pattern: 'KEY', glob: '**/.env*' }), /env file is never opened/);
  assert.match(read('Glob', { pattern: 'apps/{.env,.env.local}' }), /env file is never opened/);
  assert.equal(read('Read', { file_path: join(dir, '.env.example') }), '');
  assert.equal(read('Read', { file_path: join(dir, 'src/env.ts') }), '');
});

test('no other agent is held to the grader rules, and a grader with an unknown brief only to the env rule', () => {
  const { s, dir, read } = grading();
  const outside = { file_path: join(s.root, 'settings.json') };
  assert.equal(read('Read', outside, { agent_type: 'mycommand-reviewer' }), '');
  assert.equal(read('Read', outside, { agent_id: undefined }), '');
  assert.match(read('Read', outside, { agent_type: 'my-command:mycommand-grader' }), /outside the two places/);
  s.agent('g2', 'Grade it.');
  assert.equal(read('Read', outside, { agent_id: 'g2' }), '');
  assert.match(read('Read', { file_path: join(dir, '.env') }, { agent_id: 'g2' }), /env file/);
});

test('a grader that checks the claims of a report is held to that folder and the repo', () => {
  const { s, dir, read } = grading();
  const folder = join(s.root, 'claims', 'check-1');
  mkdirSync(folder, { recursive: true });
  s.agent('c1', `Grade: check the claims in a draft report. Folder: ${folder}. Repo: ${dir}. Read README.md there.`);
  const by = { agent_id: 'c1' };
  assert.equal(read('Read', { file_path: join(folder, 'record.md') }, by), '');
  assert.equal(read('Read', { file_path: join(dir, 'a.txt') }, by), '');
  assert.match(read('Read', { file_path: join(s.root, 'settings.json') }, by), /outside the two places/);
});

test('an agent that writes requirements may read the request and a file the request names', () => {
  const { s, dir, read } = grading();
  const run = join(s.root, 'store', 'runs', 'ship-2');
  mkdirSync(run, { recursive: true });
  const named = join(s.root, 'wanted.md');
  writeFileSync(join(run, 'request.jsonl'), JSON.stringify({ cwd: dir, text: `/ship what ${named} says` }));
  s.agent('g3', `Job: write requirements. Request: ${join(run, 'request.jsonl')}`);
  const mine = { agent_id: 'g3' };
  assert.equal(read('Read', { file_path: join(run, 'request.jsonl') }, mine), '');
  assert.equal(read('Read', { file_path: named }, mine), '');
  assert.equal(read('Read', { file_path: join(dir, 'a.txt') }, mine), '');
  assert.match(read('Read', { file_path: s.transcript }, mine), /outside the two places/);
  // The request names a file and the repo, not the folders above them.
  assert.match(read('Grep', { pattern: 'x', path: dirname(dir) }, mine), /outside the two places/);
  assert.match(read('Grep', { pattern: 'x', path: '/' }, mine), /outside the two places/);
});
