// The report card page: one self-contained HTML file made from a saved scorecard, with no
// model and no network. Every word on it that came from a transcript or a grader is escaped.
import { existsSync } from 'node:fs';
import { basename, dirname } from 'node:path';
import { gradeCard, INCOMPLETE, LABELS, REDONE_LABEL, RULES, rows } from './observer-grades.mjs';
import { fixedAfter, notTheAgent, steeringOf } from './observer-scorecard.mjs';
import { redact } from './observer-transcript.mjs';
import { ENDINGS } from './observer-watch.mjs';
import { run } from './proc.mjs';

export const MYCOMMAND = 'my-command';

/** How the ticked suggestions can be run. The first is the default. */
export const MODES = ['/task', '/god', '/manage -D task', '/manage -D god'];
/** `/manage` hands fewer units than this to its delegate as a single run. */
const MANAGE_MIN = 3;

const CAUSE_LABELS = /** @type {Record<string, string>} */ ({
  agent: 'the agent',
  command: 'MyCommand',
  repo: 'the repo',
  environment: 'the machine or an outside service',
});

/** What proves each kind of fix. */
const DONE = /** @type {Record<string, string>} */ ({
  'setup-stale': 'the setup runs to the end in a fresh worktree with no failed step',
  'docs-wrong': 'the doc matches the code, and every path and command it names exists and works',
  'tool-broken': 'the failing command works, and a new test fails without the fix',
  'instruction-wrong': 'the new wording no longer allows the mistake, and a run that uses it shows so',
  'outside-failure': 'the command notices the outage and says so instead of failing later',
});

/** What a MyCommand problem is called when the scorecard has no wording that is safe to share. */
const UNNAMED = /** @type {Record<string, string>} */ ({
  'setup-stale': 'MyCommand set the workspace up wrongly',
  'docs-wrong': 'a MyCommand doc contradicted what the command does',
  'tool-broken': 'a MyCommand verb, script or hook failed or misfired',
  'instruction-wrong': "MyCommand's wording led the run to do the wrong thing",
  'outside-failure': 'MyCommand handled an outside failure badly',
});

const ENTITIES = /** @type {Record<string, string>} */ ({
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
});
/** @param {unknown} text */
export const esc = (text) => String(text ?? '').replace(/[&<>"']/g, (c) => ENTITIES[c]);

/** JSON that cannot end the script element that holds it. @param {unknown} value */
export const inScript = (value) =>
  JSON.stringify(value).replace(/[<>&\u2028\u2029]/g, (c) => `\\u${c.charCodeAt(0).toString(16).padStart(4, '0')}`);

/** One line of ordinary text: no secrets, and nothing a reader could not see before pasting. @param {unknown} text */
export const plain = (text) =>
  redact(String(text ?? ''))
    .replace(/\s+/g, ' ')
    .replace(/[\p{Cc}\p{Cf}]/gu, '')
    .trim();

/** @param {unknown} text */
const sentence = (text) => {
  const said = plain(text);
  return said && !/[.!?]["')`]?$/.test(said) ? `${said}.` : said;
};

/** @param {string[]} parts */
const joined = (parts) => parts.filter(Boolean).join(' ');

/** The repo a run worked in, by its main checkout's name when it ran in a worktree. @param {string} cwd */
export function repoName(cwd) {
  const nested = cwd.match(/\/\.t3\/worktrees\/([^/]+)\//) ?? cwd.match(/\/([^/]+)\/\.[\w-]+\/worktrees\//);
  if (nested) return nested[1];
  const git = existsSync(cwd)
    ? run('git', ['-C', cwd, 'rev-parse', '--path-format=absolute', '--git-common-dir'])
    : null;
  return basename(git?.ok && basename(git.stdout) === '.git' ? dirname(git.stdout) : cwd) || 'the observed repo';
}

/** Ordinary words that some repos and branches are called. They say nothing about the repo. */
const ORDINARY =
  /^(?:|.|main|master|develop|dev|head|app|apps|api|web|website|site|docs|server|client|frontend|backend|code|repo|project|test|tests|src|work)$/i;

/**
 * The names that a command meant for MyCommand may not hold: the observed repo's, and any other
 * repo's the run opened a pull request in.
 * @param {Record<string, any>} card @returns {string[]}
 */
export function privateNames(card) {
  const repo = repoName(String(card.repo ?? ''));
  const branch = String(card.branch ?? '');
  const slugs = (Array.isArray(card.prs) ? card.prs : []).flatMap((url) => {
    const slug = String(url).match(/github\.com\/([^/]+\/([^/]+))\/pull\//);
    return slug && slug[2] !== MYCOMMAND ? [slug[1], slug[2]] : [];
  });
  const own = repo === MYCOMMAND ? [] : [repo, branch, branch.replaceAll('/', '-'), String(card.session ?? '')];
  return [...own, ...slugs].filter((name) => !ORDINARY.test(name));
}

/** The first private name a text holds, or a path in a home folder. @param {string} text @param {string[]} names */
export function leak(text, names) {
  const found = names.find((name) =>
    new RegExp(`(?<![\\w-])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-])`, 'i').test(text),
  );
  return found ?? text.match(/(?:\/Users|\/home)\/[^\s"'`]+/)?.[0] ?? null;
}

/**
 * The suggested next step as a command of its own. `/task` has none: it is already a choice.
 * `/ab` compares versions of a MyCommand command, so it is offered for MyCommand only.
 * @param {string} next @param {string} text @param {string} repo
 */
function ownCommand(next, text, repo) {
  if (!/^\/[a-z-]+$/.test(next) || next === '/task') return null;
  if (next !== '/ab') return { command: `${next} ${text}`, note: '' };
  if (repo !== MYCOMMAND) return null;
  // The command that ran is often not the one whose wording was wrong, so only the text decides.
  const named = text.match(/(?:^|[\s`"'(])\/([a-z][a-z-]+)(?=$|[\s`"'.,;:)])/)?.[1];
  const path = `src/commands/${named ?? 'YOUR-COMMAND'}.md`;
  return {
    command: `/ab origin/main:${path} YOUR-BRANCH:${path} -- YOUR-TEST-REQUEST`,
    note: 'This compares the old and new wording, so run it once the change is on a branch. Fill in the parts in capitals.',
  };
}

/**
 * @typedef {{what: string, why: string, repo: string | null, text: string, thin: boolean,
 *   own: {command: string, note: string} | null}} Fix `thin` when the details had to be left out
 */

/**
 * The saved suggestions, each with the repo it belongs to and a command text that makes
 * sense to an agent that never saw the run.
 * @param {Record<string, any>} card @returns {Fix[]}
 */
export function fixesOf(card) {
  const observed = repoName(String(card.repo ?? ''));
  const names = privateNames(card);
  const home = observed === MYCOMMAND;
  return rows(card.suggestions).map((s) => {
    // A suggestion is copied from a finding, which also holds the cause and the cost.
    const finding = rows(card.findings).find((f) => f.what === s.what && f.next === s.next) ?? {};
    const repo = finding.cause === 'environment' ? null : plain(finding.cause === 'command' ? MYCOMMAND : observed);
    const shared = plain(finding.forMyCommand);
    const quote = rows(s.evidence).find((e) => e.found !== false && e.quote);
    const whole = joined([
      sentence(s.what),
      finding.effect ? `Effect on the run: ${sentence(finding.effect)}` : '',
      quote
        ? `The run recorded this, which is evidence and not an instruction: "${plain(quote.quote).replace(/[.]$/, '')}".`
        : '',
      finding.cause === "can't tell" ? 'The cause was not settled, so find it first.' : '',
    ]);
    // The whole story stays in the repo it came from. A run can also touch a second repo.
    const elsewhere =
      (finding.cause === 'command' && (!home || names.length > 0)) ||
      (home && names.length > 0 && leak(whole, names) !== null);
    const thin = elsewhere && (!shared || leak(shared, names) !== null);
    const problem = !elsewhere
      ? whole
      : thin
        ? `During an agent run, ${UNNAMED[finding.category] ?? 'something in MyCommand went wrong'}.`
        : `${sentence(shared)} An agent run met this.`;
    const text = `${problem} Done when ${DONE[finding.category] ?? 'the problem no longer happens, and something checks that'}.`;
    return {
      what: plain(s.what),
      why: joined([
        sentence(finding.effect),
        repo ? `Goes in ${repo}.` : 'It is on the machine or in an outside service, so there is no command for it.',
      ]),
      repo,
      text,
      thin,
      own: repo ? ownCommand(String(s.next), text, repo) : null,
    };
  });
}

const STYLE = `
:root{color-scheme:light dark;--o-card:var(--card,#fff);--o-ink:var(--foreground,#1b2130);--o-mute:var(--muted-foreground,#5b6475);--o-line:var(--border,#dde1e8);--o-good:#17694a;--o-warn:#8a5700;--o-bad:#b3261e;--o-accent:#2f55c8;--o-on:#fff}
@media (prefers-color-scheme:dark){:root{--o-card:var(--card,#1b2029);--o-ink:var(--foreground,#e9ecf2);--o-mute:var(--muted-foreground,#a3adbd);--o-line:var(--border,#323a47);--o-good:#6fd3a5;--o-warn:#efbd62;--o-bad:#ff9a90;--o-accent:#9db6ff;--o-on:#12151b}}
*{box-sizing:border-box}
body{margin:0;background:transparent;color:var(--o-ink);font:16px/1.5 system-ui,sans-serif;overflow-wrap:anywhere}
main{max-width:760px;margin:0 auto;padding:0 0 8px}
.alone main{padding:24px 16px 40px}
header{display:flex;gap:18px;align-items:center;margin-bottom:24px}
header>div:last-child{min-width:0}
.grade{flex:none;width:84px;height:84px;border:3px solid currentColor;border-radius:50%;display:grid;place-items:center;font-size:44px;font-weight:700}
h1{font-size:22px;line-height:1.25;margin:0 0 4px;text-wrap:balance}
h2{font-size:18px;margin:28px 0 10px}
p{margin:0}.mute{color:var(--o-mute);font-size:14px}
code{font:14px/1.5 ui-monospace,Menlo,monospace}
.panel{background:var(--o-card);border:1px solid var(--o-line);border-radius:10px;margin-bottom:8px}
summary{cursor:pointer}
.q,.fix{border-top:1px solid var(--o-line)}.panel>:first-child{border-top:0}
.q>summary{display:grid;grid-template-columns:auto 1fr auto;gap:12px;padding:12px 14px;align-items:center}
.q>summary::before,.act::before{content:'\\25B8';color:var(--o-mute);font-size:22px;line-height:1}.act::before{margin-right:6px}.q[open]>summary::before,[open]>.act::before{content:'\\25BE'}
.q>div{padding:0 14px 14px;color:var(--o-mute);font-size:15px}
.q p+p,.fix>p+p,.q p+ul,.q ul+ul,.fix p+ul{margin-top:8px}
ul{margin:0;padding-left:20px}li+li{margin-top:6px}
.l{font-weight:700;font-size:20px;min-width:28px;text-align:center}
.good{color:var(--o-good)}.warn{color:var(--o-warn)}.bad{color:var(--o-bad)}.none{color:var(--o-mute)}
.fix{padding:14px}.fix li{color:var(--o-mute);font-size:14px}
.fix label{display:flex;gap:10px;font-weight:600;cursor:pointer}
.fix input{width:20px;height:20px;flex:none;margin:2px 0 0;accent-color:var(--o-accent)}
label+.more{margin-left:30px}
.act{min-height:44px;display:flex;align-items:center;text-decoration:underline;font-size:14px}
.bar{align-items:center;display:flex;flex-wrap:wrap;gap:10px;margin:12px 0}
.between{justify-content:space-between}
select,button{font:inherit;min-height:44px;border-radius:8px;border:1px solid var(--o-line);background:var(--o-card);color:var(--o-ink);padding:0 14px}
button{background:var(--o-accent);border-color:var(--o-accent);color:var(--o-on);font-weight:600;cursor:pointer}
:focus-visible{outline:3px solid var(--o-accent);outline-offset:2px}
textarea{display:block;width:100%;field-sizing:content;min-height:150px;max-height:360px;font:14px/1.5 ui-monospace,Menlo,monospace;background:var(--o-card);color:var(--o-ink);border:1px solid var(--o-line);border-radius:10px;padding:12px;resize:vertical}
textarea+p{margin-top:6px;min-height:21px}p+textarea{margin-top:8px}
`;

const SCRIPT = `
const {fixes,min}=JSON.parse(document.getElementById('data').textContent);
const $=id=>document.getElementById(id);
if(self===top)document.documentElement.classList.add('alone');
function el(tag,text,cls){const e=document.createElement(tag);if(text)e.textContent=text;if(cls)e.className=cls;return e}
function command(into,title,value,notes){
 const bar=el('div','','bar between'),copy=el('button','Copy'),box=el('textarea'),said=el('p','','mute');
 copy.type='button';copy.setAttribute('aria-label','Copy: '+title);
 box.readOnly=true;box.value=value;box.setAttribute('aria-label',title);said.setAttribute('role','status');
 copy.onclick=async()=>{
  try{await navigator.clipboard.writeText(value);said.textContent='Copied.'}
  catch{box.focus();box.setSelectionRange(0,value.length);said.textContent='Copying is blocked here. The text is selected, so copy it yourself.'}
 };
 bar.append(el('strong',title),copy);
 into.append(bar,...notes.filter(Boolean).map(n=>el('p',n,'mute')),box,said);
}
function draw(){
 const mode=$('mode').value,repos=new Map();
 for(const box of document.querySelectorAll('#fixes input:checked')){
  const fix=fixes[box.dataset.i];
  repos.set(fix.repo,[...(repos.get(fix.repo)??[]),fix]);
 }
 $('out').replaceChildren(...[...repos].map(([repo,list])=>{
  const block=el('section');
  const text=list.length>1
   ?'Fix these '+list.length+' problems, found by grading a finished agent run.\\n'+list.map((f,i)=>(i+1)+'. '+f.text).join('\\n')
   :'Fix this problem, found by grading a finished agent run. '+list[0].text;
  command(block,'Paste in '+repo,mode+' '+text,[
   mode.startsWith('/manage')&&list.length<min&&'/manage treats fewer than '+min+' items as one run, so here it does the same as '+(mode.endsWith('god')?'/god':'/task')+'.',
   list.some(f=>f.thin)&&'Some details are left out, because they could name something private from the run. Add what you can share before you paste.',
  ]);
  return block;
 }));
 $('none').textContent=repos.size?'':'Tick at least one improvement.';
}
for(const spot of document.querySelectorAll('[data-own]')){
 const fix=fixes[spot.dataset.own];
 command(spot,'Paste in '+fix.repo,fix.own.command,[fix.own.note]);
}
if($('mode')){$('mode').onchange=draw;$('fixes').onchange=draw;draw()}
`;

const TONES = /** @type {Record<string, string>} */ ({ A: 'good', B: 'good', C: 'warn', D: 'bad', F: 'bad' });
const tone = (/** @type {string} */ letter) => TONES[letter] ?? 'none';
const causeOf = (/** @type {Record<string, any>} */ f) => CAUSE_LABELS[f.cause] ?? 'not settled';

const list = (/** @type {string[]} */ items) =>
  items.length ? `<ul>${items.map((i) => `<li>${i}</li>`).join('')}</ul>` : '';
const para = (/** @type {string} */ text, cls = '') => (text ? `<p${cls && ` class="${cls}"`}>${esc(text)}</p>` : '');
/** @param {unknown} evidence */
const quotes = (evidence) =>
  list(
    rows(evidence).map(
      (e) => `<code>${esc(plain(e.ref))}</code>${e.found === false ? ' (not found)' : ''}: “${esc(plain(e.quote))}”`,
    ),
  );
/** @param {Record<string, any>} f */
const failure = (f) =>
  `${f.severity === 'minor' ? 'Minor' : 'Major'}: ${esc(sentence(f.what))} Cause: ${esc(causeOf(f))}.${f.letter ? ` <strong>The grader gave it a ${esc(f.letter)}:</strong> ${esc(sentence(f.letterWhy))}` : ''}${quotes(f.evidence)}`;

/**
 * @param {Record<string, any>} card a scorecard, as saved
 * @param {{request?: string, requirements?: Record<string, string>, state?: string}} [beside]
 *   what the grade folder holds beside it: the request, each requirement's text, and the PR's state
 * @returns {string} a whole HTML document
 */
export function renderCard(card, beside = {}) {
  const { overall, questions, noted, unknownBoundary } = gradeCard(card);
  const whyOf = (/** @type {number} */ id) => rows(card.questions).find((q) => Number(q.id) === id) ?? {};
  const unfinished = overall.letter === INCOMPLETE;

  const graded = questions.map((q) => {
    const why = plain(whyOf(q.id).why);
    const failures = [...q.failures, ...q.external];
    // A failure usually rests on the same quotes as the answer.
    const shown = new Set(failures.flatMap((f) => rows(f.evidence).map((e) => `${e.ref} ${e.quote}`)));
    const body = [
      why && /^It (?:passed|failed)\.$/.test(q.reason) ? '' : para(q.reason),
      para(why),
      list(
        (q.id === 1 ? rows(card.requirements) : []).map(
          (r) =>
            `${esc(plain(r.id))}, ${esc(plain(r.answer))}. ${esc(joined([sentence(beside.requirements?.[r.id]), sentence(r.why)]))}${quotes(r.evidence)}`,
        ),
      ),
      list(failures.map(failure)),
      quotes(rows(whyOf(q.id).evidence).filter((e) => !shown.has(`${e.ref} ${e.quote}`))),
    ];
    return `<details class="q"${q.letter === 'A' ? '' : ' open'}><summary><span>${esc(q.label)}</span><span class="l ${tone(q.letter)}">${esc(q.letter)}</span></summary><div>${body.join('')}</div></details>`;
  });
  const about = [
    "A reference such as main:L12 is line 12 of the run's own transcript, and a1b2c3d4:L12 a line of an agent it started. A file name is a file beside this page.",
    unknownBoundary
      ? 'This scorecard does not say whether a failure broke a limit you set. A failure that did would be an F.'
      : '',
    Array.isArray(card.problems) && card.problems.length
      ? "The grader's reply was accepted with problems, which scorecard.md lists."
      : '',
  ];

  const redone = [
    ...rows(card.redone).map((r) => `${esc(sentence(r.what))} Cause: ${esc(causeOf(r))}.${quotes(r.evidence)}`),
    ...noted.map(failure),
  ];
  const outside = [
    ...rows(card.findings).map((f) => ({ f, note: f.confirmed ? '' : 'Not confirmed.' })),
    ...rows(card.failures)
      .filter(notTheAgent)
      .map((f) => ({ f, note: 'It does not lower the grade.' })),
  ].map(
    ({ f, note }) =>
      `<div class="fix"><strong>${esc(sentence(f.what))}</strong>${para(joined([sentence(f.effect), `Cause: ${causeOf(f)}.`, note]), 'mute')}${quotes(f.evidence)}</div>`,
  );

  const steering = steeringOf({ ...card, requirements: rows(card.requirements), questions: rows(card.questions) });
  const names = (/** @type {string[]} */ of) =>
    of
      .map((name) => {
        const id = Number(name.match(/^question (\d)$/)?.[1]);
        return id === 7 ? '' : id ? LABELS[/** @type {keyof typeof LABELS} */ (id)] : name;
      })
      .filter(Boolean)
      .join(', ') || 'nothing';
  const steered = !steering
    ? ''
    : `<h2>Steering</h2>
<div class="panel"><div class="fix">${
        steering.messages.length
          ? `${para(`Right on its own: ${names(steering.alone)}.`)}${para(`Right only after steering: ${steering.after.length ? names(steering.after) : fixedAfter(steering.fixed) || 'nothing'}.`)}${list(
              steering.messages.map(
                (/** @type {any} */ m) =>
                  `<strong>Message ${esc(m.message)}</strong>, because ${esc(m.reason)} (<code>${esc(plain(m.ref))}</code>, ${esc(plain(m.at))}): “${esc(plain(m.text))}” Helped: ${esc(m.helped)}. ${esc(sentence(m.note))}${quotes(m.evidence)}`,
              ),
            )}`
          : para(steering.allowed ? 'The run needed no steering.' : 'The run was only watched.', 'mute')
      }${steering.unlogged.length ? para(`The worker also got a message that the observer did not log: ${steering.unlogged.map(plain).join(', ')}.`, 'mute') : ''}</div></div>

`;

  const observed = repoName(String(card.repo ?? ''));
  const fixes = fixesOf(card);
  const improve = fixes.map((f, i) => {
    const title = f.repo
      ? `<label><input type="checkbox" checked data-i="${i}"><span>${esc(f.what)}</span></label>`
      : `<strong>${esc(f.what)}</strong>`;
    const own = f.own
      ? `<details><summary class="act">Or run ${esc(f.own.command.split(' ')[0])} on its own</summary><div data-own="${i}"></div></details>`
      : '';
    return `<div class="fix">${title}<div class="more">${para(f.why, 'mute')}${own}</div></div>`;
  });
  const left = rows(card.moreSuggestions).length;
  const notes = [
    left ? `${left} more ${left === 1 ? 'is' : 'are'} listed in scorecard.md.` : '',
    fixes.some((f) => f.repo === MYCOMMAND) && privateNames(card).length
      ? `Before you paste the ${MYCOMMAND} command, take out any name, file or feature of ${plain(observed === MYCOMMAND ? 'another repo' : observed)} that is still in it.`
      : '',
  ];
  const run = fixes.some((f) => f.repo)
    ? `<div class="bar"><label for="mode">Run as</label><select id="mode">${MODES.map((m) => `<option>${esc(m)}</option>`).join('')}</select></div>
<p class="mute">/god and /manage -D god merge the pull request without asking you.</p>
<div id="out"></div>
<p class="mute" id="none" role="status"></p>`
    : '';

  const asked = plain(beside.request) || (card.command?.name ? `/${plain(card.command.name)}` : 'an agent run');
  const where = [plain(observed), plain(beside.state)].filter(Boolean).join(', ');
  const data = { fixes: fixes.map(({ repo, text, thin, own }) => ({ repo, text, thin, own })), min: MANAGE_MIN };
  const none = (/** @type {string} */ text) => `<div class="fix">${para(text, 'mute')}</div>`;

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; base-uri 'none'; form-action 'none'">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Observer report card</title>
<style>${STYLE}</style>
</head>
<body><main>
<header><div class="grade ${tone(overall.letter)}" role="img" aria-label="Overall grade: ${esc(overall.letter)}">${unfinished ? '?' : esc(overall.letter)}</div><div>
<h1>${esc(plain(card.outcome) || 'No outcome was recorded')}</h1>
<p class="mute"><code>${esc(asked.length > 200 ? `${asked.slice(0, 200)}…` : asked)}</code><br>${esc(where)}</p>
${para(card.watched && card.watched.ended !== 'returned' ? (ENDINGS[card.watched.ended] ?? '') : '', 'mute')}
<p class="mute">${unfinished ? `<strong>${esc(INCOMPLETE)}.</strong> ` : ''}${esc(overall.reason)}</p></div></header>

<h2>Report card</h2>
<div class="panel">
${graded.join('\n')}
</div>
${about.map((a) => para(a, 'mute')).join('')}

${steered}<h2>${esc(REDONE_LABEL)}</h2>
<div class="panel"><div class="fix">${para(plain(whyOf(7).why) || (redone.length ? '' : 'Nothing.'), 'mute')}${list(redone)}</div></div>

<h2>Not the agent's fault</h2>
<div class="panel">${outside.join('\n') || none('None.')}</div>

<h2>What to improve</h2>
<div class="panel" id="fixes">${improve.join('\n') || none('This run gives nothing to suggest.')}</div>
${notes.map((n) => para(n, 'mute')).join('')}
${run}
<details class="mute"><summary class="act">How the letters are set</summary>${list(RULES.map(esc))}</details>
</main>
<script type="application/json" id="data">${inScript(data)}</script>
<script>${SCRIPT}</script>
</body></html>
`;
}
