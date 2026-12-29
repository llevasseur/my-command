import assert from 'node:assert/strict';
import { test } from 'node:test';
import vm from 'node:vm';
import { fixesOf, leak, MODES, MYCOMMAND, privateNames, renderCard, repoName } from './observer-card.mjs';

const proof = [{ ref: 'main:L88', quote: 'setup: scripts/gen-labels.sh: No such file', found: true }];

/** A made-up finding. @param {Record<string, unknown>} [more] @returns {Record<string, any>} */
const finding = (more = {}) => ({
  category: 'setup-stale',
  cause: 'repo',
  confirmed: true,
  what: 'The setup script calls a script that no longer exists',
  effect: 'It cost two retries',
  next: '/task-bootstrap',
  forMyCommand: '',
  evidence: proof,
  ...more,
});
const ofMyCommand = (/** @type {Record<string, unknown>} */ more = {}) =>
  finding({
    category: 'instruction-wrong',
    cause: 'command',
    what: 'The command never says to test tea-shop again after a review fix',
    effect: 'The basket page of tea-shop shipped untested',
    next: '/ab',
    forMyCommand: 'The review step of `/review` does not say to run the app check again when a fix changes code',
    ...more,
  });

/** A made-up scorecard with these findings, each suggested. @param {Record<string, any>[]} findings */
const card = (findings = [], more = {}) => ({
  schema: 1,
  outcome: 'The basket works.',
  command: { name: 'god', version: 'abc' },
  repo: '/work/tea-shop',
  branch: 'feat/gift-wrap',
  prs: ['https://github.com/example/tea-shop/pull/41'],
  session: '11111111-0000-4000-8000-000000000001',
  requirements: [{ id: 'R1', answer: 'pass', why: '', evidence: proof }],
  questions: [1, 2, 3, 4, 5, 6, 7].map((id) => ({ id: String(id), answer: 'pass', why: 'Fine.', evidence: proof })),
  failures: [],
  findings,
  redone: [],
  suggestions: findings.map(({ what, next, evidence }) => ({ what, next, evidence })),
  moreSuggestions: [],
  problems: [],
  ...more,
});

/** Just enough of an element for the page's script. */
class Element {
  constructor(/** @type {string} */ tag = 'div') {
    this.tag = tag;
    /** @type {Element[]} */
    this.children = [];
    /** @type {Record<string, string>} */
    this.dataset = {};
    /** @type {Record<string, string>} */
    this.attributes = {};
    this.textContent = '';
    this.value = '';
    this.checked = true;
    /** @type {any} */
    this.onchange = null;
    /** @type {any} */
    this.onclick = null;
    /** @type {number[] | null} */
    this.selected = null;
  }
  append(/** @type {Element[]} */ ...children) {
    this.children.push(...children);
  }
  replaceChildren(/** @type {Element[]} */ ...children) {
    this.children = children;
  }
  setAttribute(/** @type {string} */ name, /** @type {string} */ value) {
    this.attributes[name] = value;
  }
  focus() {}
  setSelectionRange(/** @type {number} */ from, /** @type {number} */ to) {
    this.selected = [from, to];
  }
  /** @returns {Element[]} */
  all(/** @type {string} */ tag) {
    return this.children.flatMap((c) => [...(c.tag === tag ? [c] : []), ...c.all(tag)]);
  }
}

/** Run a page's own script. @param {string} html @param {(text: string) => Promise<void>} writeText */
function open(html, writeText) {
  const data = html.match(/<script type="application\/json" id="data">(.*?)<\/script>/s)?.[1] ?? '';
  const script = html.match(/<script>(.*?)<\/script>/s)?.[1] ?? '';
  const boxes = [...html.matchAll(/<input type="checkbox" checked data-i="(\d+)">/g)].map((m) => {
    const box = new Element('input');
    box.dataset.i = m[1];
    return box;
  });
  const own = [...html.matchAll(/data-own="(\d+)"/g)].map((m) => {
    const spot = new Element();
    spot.dataset.own = m[1];
    return spot;
  });
  const ids = /** @type {Record<string, Element>} */ ({ data: new Element() });
  ids.data.textContent = data;
  for (const id of ['mode', 'fixes', 'out', 'none']) if (html.includes(`id="${id}"`)) ids[id] = new Element();
  if (ids.mode) ids.mode.value = MODES[0];
  const window = {};
  vm.runInNewContext(script, {
    self: window,
    top: window,
    navigator: { clipboard: { writeText } },
    document: {
      documentElement: { classList: { add() {} } },
      getElementById: (/** @type {string} */ id) => ids[id] ?? null,
      createElement: (/** @type {string} */ tag) => new Element(tag),
      querySelectorAll: (/** @type {string} */ selector) =>
        selector === '[data-own]' ? own : boxes.filter((b) => b.checked),
    },
  });
  return { ids, boxes, own, commands: () => ids.out.all('textarea').map((t) => t.value) };
}
const allowed = async () => {};

test('transcript text cannot become markup, close the script or load anything', () => {
  const attack =
    '</script><script>alert(1)</script><img src=x onerror=alert(1)>"\' onload="x" </details></textarea><!--';
  const page = renderCard(
    card([finding({ what: attack, effect: attack, evidence: [{ ref: attack, quote: attack, found: true }] })], {
      outcome: attack,
      command: { name: attack },
      repo: `/work/${attack.replaceAll('/', '')}`,
      questions: [{ id: '1', answer: attack, why: attack, evidence: [{ ref: attack, quote: attack }] }],
      requirements: [{ id: attack, answer: attack, why: attack }],
      redone: [{ what: attack, cause: attack, evidence: [] }],
      failures: [{ question: 1, category: 'x', severity: attack, cause: attack, what: attack, evidence: [] }],
    }),
    { request: attack, requirements: { R1: attack }, state: attack },
  );
  assert.equal(page.match(/<script/g)?.length, 2);
  assert.equal(page.match(/<\/script/g)?.length, 2);
  assert.doesNotMatch(page, /<img|<!--|<\/textarea/);
  assert.match(page, /&lt;\/script&gt;&lt;script&gt;alert\(1\)/);
  // The command still holds the text as it was, once the page's script reads it.
  assert.ok(open(page, allowed).commands()[0].includes('</script><script>alert(1)'));
});

test('the page asks for nothing from the network, and its policy allows nothing', () => {
  const page = renderCard(card([finding(), ofMyCommand()]));
  assert.match(page, /Content-Security-Policy" content="default-src 'none'/);
  assert.doesNotMatch(page, /https?:|<link|<img|@import|url\(|\bsrc=|fetch\(/);
});

test('one command per repo, and several suggestions for one repo become one numbered list', () => {
  const docs = finding({ category: 'docs-wrong', what: 'The guide names a missing file', next: '/docs' });
  const page = open(renderCard(card([finding(), docs, ofMyCommand()])), allowed);
  const [shop, mine, ...rest] = page.commands();
  assert.deepEqual(rest, []);
  assert.match(shop, /^\/task Fix these 2 problems.*\n1\. The setup script.*\n2\. The guide names/);
  assert.match(mine, /^\/task Fix this problem.* The review step of/);
  assert.deepEqual(
    page.ids.out.all('strong').map((s) => s.textContent),
    ['Paste in tea-shop', `Paste in ${MYCOMMAND}`],
  );

  page.boxes[0].checked = false;
  page.ids.fixes.onchange();
  assert.match(page.commands()[0], /^\/task Fix this problem.*The guide names/);
  for (const box of page.boxes) box.checked = false;
  page.ids.fixes.onchange();
  assert.deepEqual(page.commands(), []);
  assert.match(page.ids.none.textContent, /Tick at least one/);
});

test('the choice of how to run starts every command, and /manage says when it is one run', () => {
  const page = open(renderCard(card([finding(), finding({ what: 'b' }), finding({ what: 'c' })])), allowed);
  const notes = () => page.ids.out.all('p').map((p) => p.textContent);
  for (const mode of MODES) {
    page.ids.mode.value = mode;
    page.ids.mode.onchange();
    assert.ok(page.commands()[0].startsWith(`${mode} Fix these 3`), mode);
    assert.doesNotMatch(notes().join(), /as one run/);
  }
  page.boxes[0].checked = false;
  page.ids.fixes.onchange();
  assert.match(notes().join(), /fewer than 3 items as one run.*same as \/god/);
});

test('copying says so, and a blocked clipboard selects the text and says so', async () => {
  const html = renderCard(card([finding()]));
  /** @type {string[]} */
  const copied = [];
  const good = open(html, async (text) => void copied.push(text));
  await good.ids.out.all('button')[0].onclick();
  assert.deepEqual(copied, good.commands());
  assert.match(good.ids.out.all('p')[0].textContent, /Copied/);

  const blocked = open(html, async () => {
    throw new Error('NotAllowedError');
  });
  await blocked.ids.out.all('button')[0].onclick();
  const [box] = blocked.ids.out.all('textarea');
  assert.deepEqual(box.selected, [0, box.value.length]);
  assert.match(blocked.ids.out.all('p')[0].textContent, /blocked/);
});

test('a next step that is another command is also offered on its own', () => {
  const page = open(renderCard(card([finding(), ofMyCommand(), finding({ what: 'b', next: '/task' })])), allowed);
  const [bootstrap, ab, ...rest] = page.own.map((spot) => spot.all('textarea')[0].value);
  assert.deepEqual(rest, []);
  assert.match(bootstrap, /^\/task-bootstrap The setup script/);
  assert.match(ab, /^\/ab origin\/main:src\/commands\/review\.md YOUR-BRANCH:src\/commands\/review\.md -- /);
  assert.equal(fixesOf(card([finding({ next: '/correct' })]))[0].own?.command.startsWith('/correct '), true);
});

test('a command names the problem, the evidence and what proves the fix', () => {
  const [fix] = fixesOf(card([finding()]));
  assert.match(fix.text, /^The setup script calls a script that no longer exists\. Effect on the run: It cost two/);
  assert.match(fix.text, /"setup: scripts\/gen-labels\.sh: No such file"\. Done when the setup runs to the end/);
  assert.equal(fix.repo, 'tea-shop');
});

test('a command for MyCommand holds nothing private from the observed repo', () => {
  const [fix] = fixesOf(card([ofMyCommand()]));
  assert.equal(fix.repo, MYCOMMAND);
  assert.match(fix.text, /^The review step of `\/review` does not say.* An agent run met this\. Done when/);
  assert.doesNotMatch(JSON.stringify([fix.text, fix.own]), /tea-shop|basket|gen-labels|main:L/);
  // An older scorecard, or one whose shared wording names the repo, gets fixed words instead.
  for (const forMyCommand of [undefined, 'It broke tea-shop.', 'See /Users/someone/x.']) {
    const [thin] = fixesOf(card([ofMyCommand({ forMyCommand })]));
    assert.equal(thin.thin, true);
    assert.match(thin.text, /MyCommand's wording led the run/);
    assert.doesNotMatch(thin.text, /tea-shop|basket|someone/);
  }
  // When the observed repo is MyCommand there is nothing to keep from it, and one command.
  const same = card([finding(), ofMyCommand()], { repo: `/work/${MYCOMMAND}`, prs: [] });
  assert.deepEqual(privateNames(same), []);
  assert.equal(open(renderCard(same), allowed).commands().length, 1);
});

test('a run that started in MyCommand keeps the other repo it worked in out of the command', () => {
  const both = { repo: `/work/${MYCOMMAND}`, prs: ['https://github.com/example/tea-shop/pull/41'] };
  const [mine] = fixesOf(card([ofMyCommand()], both));
  assert.match(mine.text, /^The review step of/);
  const [named] = fixesOf(card([finding({ effect: 'It broke tea-shop' })], both));
  assert.equal(named.thin, true);
  assert.doesNotMatch(named.text, /tea-shop/);
  assert.match(fixesOf(card([finding()], both))[0].text, /^The setup script calls/);
  assert.match(renderCard(card([ofMyCommand()], both)), /feature of another repo/);
});

test("a repo's own command is not named to MyCommand, and /ab asks which command to compare", () => {
  const command = { name: 'tea-shop-deploy', version: 'x' };
  for (const forMyCommand of ['', 'A hook misfired on a quoted pipe']) {
    const [fix] = fixesOf(card([ofMyCommand({ forMyCommand })], { command }));
    assert.doesNotMatch(JSON.stringify([fix.text, fix.own]), /tea-shop/);
    assert.match(fix.own?.command ?? '', /main:src\/commands\/YOUR-COMMAND\.md/);
  }
  // Only MyCommand has the files /ab compares.
  assert.equal(fixesOf(card([ofMyCommand({ cause: "can't tell" })]))[0].own, null);
});

test('names that count as private, and ordinary words that do not', () => {
  const names = privateNames(card());
  assert.equal(leak('the tea-shop build', names), 'tea-shop');
  assert.equal(leak('branch feat-gift-wrap', names), 'feat-gift-wrap');
  assert.equal(leak('see example/tea-shop', names), 'tea-shop');
  assert.equal(leak('the main step of /god', names), null);
  assert.deepEqual(privateNames({ repo: '/work/app', branch: 'main', prs: [] }), []);
  assert.equal(leak('In pay, the step is unclear', privateNames({ repo: '/work/pay' })), 'pay');
});

test('a problem on the machine has no command and no checkbox', () => {
  const page = renderCard(card([finding({ cause: 'environment', next: '/task' })]));
  assert.doesNotMatch(page, /type="checkbox"|id="mode"/);
  assert.match(page, /no command for it/);
  open(page, allowed);
});

test('secrets and characters nobody can see never reach a command', () => {
  const token = `ghp_${'a1B2'.repeat(9)}`;
  const [fix] = fixesOf(card([finding({ what: `Uses ${token}\u202E\u200B now\nand then` })]));
  assert.match(fix.text, /^Uses \[secret removed\] now and then/);
  assert.doesNotMatch(renderCard(card([], { outcome: token })), new RegExp(token));
});

test('a worktree is named after its repo', () => {
  assert.equal(repoName('/work/tea-shop'), 'tea-shop');
  assert.equal(repoName('/work/tea-shop/.claude/worktrees/feat-x'), 'tea-shop');
  assert.equal(repoName('/Users/x/.t3/worktrees/tea-shop/feat-x-1'), 'tea-shop');
});

test('an almost empty scorecard still makes a page', () => {
  const page = renderCard({});
  assert.match(page, /Overall grade: Incomplete/);
  open(page, allowed);
});
