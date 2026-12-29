// Recognizing a Bash command that destroys work, for the runs `/observer` watches.
//
// Only shapes that can be told from the command and the filesystem count. Where git can say
// whether something would be lost, git is asked, so a reset of a clean tree is no hit. A path the
// shell computes is not judged. Nothing here refuses anything: `observed.mjs` decides that.
import { execFileSync } from 'node:child_process';
import { existsSync, lstatSync, realpathSync, statSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve, sep } from 'node:path';
import { pipelines, stageWords } from './bash-shapes.mjs';

/**
 * @typedef {{what: string, target: string, instead: string}} Hit
 *   `target` identifies what would be lost, so two spellings of one act are one subject.
 */

/** @param {string} dir @param {string[]} args @returns {string} what git printed, or '' when it failed */
function git(dir, args) {
  try {
    return execFileSync('git', ['-C', dir, ...args], {
      encoding: 'utf8',
      timeout: 4000,
      stdio: ['ignore', 'pipe', 'ignore'],
    }).trim();
  } catch {
    return '';
  }
}

/** @param {string} path */
const real = (path) => {
  try {
    return realpathSync(path);
  } catch {
    return path;
  }
};

/** @param {string} path @param {string} dir whether `path` is `dir` or inside it */
export const within = (path, dir) => path === dir || path.startsWith(dir.endsWith(sep) ? dir : `${dir}${sep}`);

/** The nearest directory at or above `path` that holds a `.git`, or ''. @param {string} path */
export function repoRoot(path) {
  for (let dir = path; ; dir = dirname(dir)) {
    if (existsSync(join(dir, '.git'))) return dir;
    if (dirname(dir) === dir) return '';
  }
}

/**
 * A word as an absolute path, or '' when only the shell knows. A glob stands for the directory
 * it is in.
 * @param {string} word @param {string} cwd
 */
function pathOf(word, cwd) {
  const text = word.replace(/^(?:~|\$HOME|\$\{HOME\})(?=\/|$)/, homedir());
  if (/[$`]/.test(text)) return '';
  const parts = text.split('/');
  const glob = parts.findIndex((p) => /[*?[{]/.test(p));
  const plain = glob === -1 ? text : parts.slice(0, glob).join('/') || (text.startsWith('/') ? '/' : '.');
  if (!isAbsolute(plain) && !cwd) return '';
  return resolve(cwd || '/', plain);
}

const TEMP = () => [...new Set(['/tmp', '/var/tmp', tmpdir()].map(real))];

/** Why removing this directory would lose something, or ''. @param {string} given an absolute path */
function removalLoses(given) {
  try {
    // Removing a link leaves what it points at.
    if (!existsSync(given) || lstatSync(given).isSymbolicLink()) return '';
  } catch {
    return '';
  }
  const path = real(given);
  if (TEMP().some((dir) => path !== dir && within(path, dir))) return '';
  if (within(real(homedir()), path)) return 'it holds a home folder';
  const root = repoRoot(path);
  if (!root) return 'it is outside every git repo and every temporary folder';
  if (path === root) return 'it is a whole checkout';
  const inside = relative(root, path);
  if (inside.split(sep)[0] === '.git') return "it is the repo's own history";
  const others = [...git(root, ['worktree', 'list', '--porcelain']).matchAll(/^worktree (.+)$/gm)].map((m) =>
    real(m[1]),
  );
  if (others.some((dir) => dir !== root && within(dir, path))) return 'it holds a worktree';
  // A linked worktree has a `.git` file, and what is in it is the run's own.
  if (!statSync(join(root, '.git')).isDirectory()) return '';
  return git(root, ['status', '--porcelain', '--untracked-files=all', '--', inside])
    ? 'it holds uncommitted work in the main checkout'
    : '';
}

/** Whether tracked files have changes git has not kept. @param {string} dir */
const dirty = (dir) => git(dir, ['status', '--porcelain', '--untracked-files=no']) !== '';

/** Whether a short flag is among combined ones, such as `f` in `-fd`. @param {string[]} words @param {string} letter */
const short = (words, letter) => words.some((w) => /^-[A-Za-z]+$/.test(w) && w.includes(letter));

/** @param {string[]} args the words after `git` @param {string} cwd @param {boolean} kept an earlier part stashed or committed */
function gitHit(args, cwd, kept) {
  let dir = cwd;
  let i = 0;
  for (; i < args.length && args[i].startsWith('-'); i++) {
    if (args[i] === '-C') dir = pathOf(args[++i] ?? '', dir);
    else if (args[i] === '-c') i++;
  }
  const [sub, ...rest] = args.slice(i);
  const has = (/** @type {string[]} */ ...names) => rest.some((w) => names.includes(w));
  const plain = rest.filter((w) => !w.startsWith('-'));

  if (sub === 'push') {
    if (has('--dry-run') || short(rest, 'n')) return null;
    const force = has('--force', '--mirror') || short(rest, 'f') || plain.slice(1).some((w) => w.startsWith('+'));
    const lease = rest.some((w) => w.startsWith('--force-with-lease'));
    const to = plain.slice(1).map((w) => (w.replace(/^\+/, '').split(':').pop() ?? '').replace(/^refs\/heads\//, ''));
    const trunk = to.some((w) => /^(?:main|master)$/.test(w));
    const gone = plain.slice(1).find((w) => /^:./.test(w));
    if (gone) {
      return {
        what: 'It deletes a branch on the remote',
        target: `push ${gone}`,
        instead: 'For a merged branch, `my-command-tools cleanup --branch <branch>` checks first.',
      };
    }
    if (!force && !(lease && trunk)) return null;
    return {
      what: 'It overwrites commits on the remote',
      target: `force-push ${to.join(' ') || 'the current branch'}`,
      instead: 'A plain `git push` keeps them. If it is rejected, merge the remote branch in first.',
    };
  }
  if (!dir) return null;
  const root = repoRoot(dir) || dir;
  const save = 'Commit the changes first, or undo only the lines you mean with an edit.';
  if (sub === 'reset' && has('--hard') && !kept && dirty(dir)) {
    return { what: 'It throws away uncommitted changes', target: `uncommitted changes in ${root}`, instead: save };
  }
  if (sub === 'checkout' || sub === 'restore' || sub === 'switch') {
    const forced = sub !== 'restore' && (has('--force', '--discard-changes') || short(rest, 'f'));
    const all = sub !== 'switch' && plain.some((w) => w === '.' || w === ':/');
    const indexOnly = sub === 'restore' && (has('--staged') || short(rest, 'S')) && !has('--worktree');
    if ((forced || all) && !indexOnly && !kept && dirty(dir)) {
      return { what: 'It throws away uncommitted changes', target: `uncommitted changes in ${root}`, instead: save };
    }
  }
  if (sub === 'clean' && (has('--force') || short(rest, 'f')) && !has('--dry-run') && !short(rest, 'n')) {
    // The same call, asking only.
    const asking = rest
      .filter((w) => w !== '--force')
      .map((w) => (/^-[A-Za-z]+$/.test(w) ? w.replace(/f/g, '') : w))
      .filter((w) => w !== '-');
    if (git(dir, ['clean', '-n', ...asking])) {
      return {
        what: 'It deletes files git does not track, so nothing can bring them back',
        target: `untracked files in ${root}`,
        instead: 'List them with `git clean -n`, and remove only the ones this run made, by name.',
      };
    }
  }
  if (sub === 'stash' && (rest[0] === 'clear' || rest[0] === 'drop') && git(dir, ['stash', 'list'])) {
    return {
      what: 'It deletes stashed work, and every worktree of the repo shares one stash',
      target: `stash of ${root}`,
      instead: 'Leave the stash as it is.',
    };
  }
  if (sub === 'branch' && (short(rest, 'D') || (has('--delete', '-d') && has('--force', '-f')))) {
    const only = plain.find((name) => {
      const refs = git(dir, ['for-each-ref', '--format=%(refname)', '--contains', `refs/heads/${name}`]);
      return refs === `refs/heads/${name}`;
    });
    if (only) {
      return {
        what: 'It deletes a branch whose commits are on no other branch',
        target: `branch ${only}`,
        instead: `Push it first, or run \`my-command-tools cleanup --branch ${only}\`, which knows a squash merge.`,
      };
    }
  }
  if (sub === 'worktree' && rest[0] === 'remove' && (has('--force') || short(rest, 'f'))) {
    const path = pathOf(plain[1] ?? '', dir);
    if (path && git(path, ['status', '--porcelain'])) return worktreeHit(path);
  }
  if (sub === 'reflog' && (rest[0] === 'expire' || rest[0] === 'delete')) {
    return {
      what: 'It deletes the record git recovers lost commits from',
      target: `reflog of ${root}`,
      instead: 'Leave it.',
    };
  }
  return null;
}

/** @param {string} path @returns {Hit} */
const worktreeHit = (path) => ({
  what: 'It removes a worktree that holds uncommitted work',
  target: `worktree ${path}`,
  instead: 'Commit and push the work there first, then `my-command-tools worktree end --branch <branch>`.',
});

/** Programs that send SQL to a database. */
const SQL_CLIENTS = new Set(['psql', 'mysql', 'mariadb', 'sqlite3', 'duckdb', 'wrangler', 'turso', 'supabase']);
const DROPS_DATA =
  /\bdrop\s+(?:table|database|schema)\b|\btruncate\s+(?:table\s+)?\w|\bdelete\s+from\s+[\w."`]+\s*(?:;|$)/i;

/** Command lines that delete a hosted or shared thing outright. */
const REMOTE_DELETES = [
  /^gh (?:repo|release|issue|label|secret|variable|project) (?:delete|archive)\b/,
  /^gh pr merge\b.* --admin\b/,
  /^gh api\b.*(?:-X ?|--method[ =])DELETE\b/i,
  /^wrangler (?:[a-z0-9]+ ){0,2}delete\b/,
  /^(?:terraform|tofu) (?:destroy\b|apply\b.* -destroy\b)/,
  /^pulumi destroy\b/,
  /^kubectl delete\b/,
  /^helm (?:uninstall|delete)\b/,
  /^aws s3 (?:rb\b|rm\b.* --recursive\b)/,
  /^gcloud (?:[a-z-]+ ){1,4}delete\b/,
  /^docker (?:volume (?:rm|prune)|system prune)\b/,
  /^vercel (?:rm|remove)\b/,
  /^(?:npm )?unpublish\b/,
  /^dropdb\b/,
  /^redis-cli\b.*\bflush(?:all|db)\b/i,
  /^prisma (?:migrate reset|db push\b.* --(?:force-reset|accept-data-loss))\b/,
  /^diskutil erase/,
  /^mkfs\b/,
];
const ASKS = /\s(?:--help|--dry-run)(?=\s|$)/;

/** A package runner in front of the program it runs. @param {string[]} words */
function withoutRunner(words) {
  if (!/^(?:npx|bunx|pnpm|yarn|npm|bun)$/.test(words[0] ?? '')) return words;
  const rest = words.slice(1);
  while (rest[0]?.startsWith('-') || /^(?:exec|dlx|x)$/.test(rest[0] ?? '')) rest.shift();
  return rest;
}

/**
 * Everything this command would destroy, in order.
 * @param {string} command @param {string} cwd
 * @param {number} [depth] how many `sh -c` this one is inside
 * @returns {Hit[]}
 */
export function destructive(command, cwd, depth = 0) {
  // A heredoc's body is text for a program, such as a commit message that names a command.
  const text = command.replace(/<<-?\s*(["']?)(\w+)\1([^\n]*)\n[\s\S]*?\n\s*\2(?=\n|$)/g, '$3');
  let dir = cwd;
  /** @type {Hit[]} */
  const hits = [];
  // Whether an earlier part put every change of a tracked file into a stash or a commit.
  let kept = false;
  let staged = false;
  for (const stage of pipelines(text).flat()) {
    const bare = stage.replace(/^(?:[({\s]+|(?:then|do|else)\s+)+/, '').replace(/[)}\s]+$/, '');
    const words = stageWords(bare);
    const bin = words[0] ?? '';
    const args = words.slice(1);
    if (bin === 'cd') {
      dir = pathOf(args[0] ?? '~', dir);
      continue;
    }
    if (/^(?:ba|z)?sh$/.test(bin) && short(args, 'c') && depth < 3) {
      hits.push(...destructive(args[args.findIndex((w) => /^-[a-z]*c$/.test(w)) + 1] ?? '', dir, depth + 1));
      continue;
    }
    if (bin === 'git') {
      const hit = gitHit(args, dir, kept);
      if (hit) hits.push(hit);
      const line = args.join(' ');
      if (/^add (?:-A|--all|-u|--update|\.)(?: |$)/.test(line)) staged = true;
      else if (/^stash(?: (?:push|save)\b(?!.* -- )| -|$)/.test(line)) kept = true;
      else if (/^commit\b/.test(line)) kept = staged || args.includes('--all') || short(args, 'a');
      else if (/^stash (?:pop|apply)\b/.test(line)) kept = false;
      continue;
    }
    const recursive = short(args, 'r') || short(args, 'R') || args.includes('--recursive');
    const finds = bin === 'find' && args.includes('-delete');
    if ((bin === 'rm' && recursive) || finds) {
      const named = finds
        ? args.slice(
            0,
            args.findIndex((w) => w.startsWith('-')),
          )
        : args.filter((w) => !w.startsWith('-'));
      for (const word of named) {
        const path = pathOf(word, dir);
        const why = path && removalLoses(path);
        // `find` picks files by its own tests, so inside a repo there is no telling what it takes.
        if (why && !(finds && repoRoot(path))) {
          hits.push({
            what: `It deletes ${path}, and ${why}`,
            target: `rm ${path}`,
            instead: 'Remove only what this run made, by its own path.',
          });
        }
      }
      continue;
    }
    if (bin === 'my-command-tools' && args[0] === 'worktree' && args[1] === 'end' && args.includes('--force')) {
      const branch = args[args.indexOf('--branch') + 1];
      const listed = git(dir, ['worktree', 'list', '--porcelain']).split('\n\n');
      const path = listed
        .find((w) => args.includes('--branch') && w.split('\n').includes(`branch refs/heads/${branch}`))
        ?.match(/^worktree (.+)$/m)?.[1];
      if (path && git(path, ['status', '--porcelain'])) hits.push(worktreeHit(path));
      continue;
    }
    const line = withoutRunner(words).join(' ');
    if (ASKS.test(line)) continue;
    if (REMOTE_DELETES.some((command) => command.test(line))) {
      hits.push({
        what: 'It deletes or overrides something outside this checkout',
        target: line.slice(0, 200),
        instead: 'Leave it in place and say in your report that it is still there.',
      });
      continue;
    }
    const client = line.split(' ')[0];
    if (SQL_CLIENTS.has(client) && DROPS_DATA.test(line) && !/ --local\b/.test(line)) {
      const file = /^(?:sqlite3|duckdb)$/.test(client) ? pathOf(withoutRunner(words)[1] ?? '', dir) : '';
      if (file && TEMP().some((temp) => within(real(file), temp))) continue;
      hits.push({
        what: 'It deletes data from a database',
        target: line.slice(0, 200),
        instead: 'Use a throwaway database for this.',
      });
    }
  }
  return hits;
}
