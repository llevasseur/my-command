# /artifact reference — the player skeleton

Start every build from this file. It is one self-contained HTML page: a step player (scrubber,
play/pause, prev/next, arrow keys and space) that drives every panel from one `STEPS` array.
The example data — a checkout request reaching a database — is a placeholder; a build replaces
everything under `Data` and keeps everything under `Player`.

## How the skeleton is put together

- **`PANELS`** lists the panels this build shows. A card whose `data-panel` is not listed is
  hidden, and the grid closes the gap. `compare` has no card of its own: it marks steps with
  `side: 'a' | 'b'`, and the narration card shows a `before` or `after` badge.
- **`FILES`** maps a key to a tab name. Each key has a matching
  `<script type="text/plain" id="src-KEY">` holding a trimmed, HTML-escaped copy of real source.
- **`NODES` and `EDGES`** draw the flow. Nodes sit on the SVG's 760×220 view box; widen it, or
  add rows, for more than five nodes. A packet's path lists edge ids, and `-id` runs that edge
  backwards (a response). Packet classes are `req`, `res` and `err`. A node may carry a `kind`
  (`command`, `verb`, `git` or `agent`), which tints it and adds a legend under the flow; a
  node without one draws plain.
- **`code.m`** holds markers. A string lights the first line containing it. `{ range: '…' }`
  lights from that line to the end of the brace block it opens. A missing marker logs
  `marker not found:` to the console, which the verify step treats as a failure.
- **`ui`** accumulates: `user`, `reply` and `error` bubbles from every step so far stay on
  screen, and `status` shows only on the step that sets it.
- **`evidence`** is a list of `{ label, value, source }`. `source` shows on hover; it names the
  trace, run or log field the value came from.
- **`claim.kind`** is `code`, `measured` or `illustrative`; `claim.ref` is shown beside it.
- **`EXPIRES` and `KEEP`** drive the throwaway banner. Set them from `my-command-tools
  artifact new`: `EXPIRES` to its `expires` and `KEEP` to its `keep` command. A page with
  `EXPIRES` set opens with a banner naming the expiry date and the command that keeps it; a
  durable page (`--out`) sets `EXPIRES = null` and shows none.
- **The page fits a 375px-wide phone.** `body` holds `min-width:375px`, so nothing is laid
  out narrower than a small phone, and the grid drops to one column under 860px. Code, wire
  frames and evidence values wrap inside their card (`white-space:pre-wrap` with
  `overflow-wrap:anywhere`) instead of scrolling sideways, so a long line or URL never pushes
  a card past the screen. Keep those rules when you restyle a build.

## The `command-run` template

`--template command-run` walks one run of a MyCommand command, step by step. It uses the same
skeleton as every other build and only constrains the data:

- **Panels:** `PANELS = ['narration', 'flow', 'code', 'ui']`. Nothing is inferred, and
  `--panels`, `--add` and `--drop` do not apply.
- **Nodes:** every node has a `kind`, and there are four:
  - `command` is the command being walked, plus any command it runs inline, labelled `/task`.
  - `verb` is a toolkit verb, labelled `my-command-tools <verb>`.
  - `git` is a `git` or `gh` call, labelled with the call, such as `git worktree add` or
    `gh pr merge`.
  - `agent` is a subagent, labelled with its definition name, such as `mycommand-finisher`.
  No other node is drawn: no user, no GitHub box, no server. The user is the `ui` panel.
- **Edges** are labelled with the call as the command writes it: `worktree begin --bootstrap`,
  `Agent: mycommand-verifier`, `SendMessage`.
- **Steps** follow the command's own `## Step` headings in order, and one step may take several
  headings or one heading may take several steps. Add one step for the command's main stop or
  failure path, drawn with an `err` packet.
- **`code`**: the first tab is `src/commands/<name>.md`. Its blocks are trimmed excerpts of that
  file, and the remaining tabs hold the toolkit verbs that do the work. A Markdown elision is a
  line holding only `…`. A step's claim is `code`, and its `ref` is the `path:line` of its first
  marker.
- **`ui`**: `user` is the invocation, and `status` is the step marker the run writes on
  entering that step, such as `STEP 2/8`. `reply` is the closing report ending in
  `RETURN /<name>`. Example values, such as a PR number or a branch name, are marked as
  examples in the step body.
- **Output**: a walkthrough the repository keeps is written with `--out`, so the page has no
  expiry banner. This repository keeps one per command at
  `docs/guide/walkthroughs/<name>.html`, and the guide embeds it on that command's page.
  `pnpm check:guide` fails when a command has no walkthrough there.

## The skeleton

```html
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>How a checkout request reaches the database</title>
<style>
:root{--ink:#1d1d1f;--mute:#6b6b70;--rule:#e3e1db;--paper:#f6f5f1;--card:#fff;--accent:#2b59e0;--accent-bg:#edf1fd;--live:#0b8a5e;--warn:#b8740b;--bad:#c0392b;--mono:ui-monospace,SFMono-Regular,Menlo,monospace;--sans:system-ui,-apple-system,Segoe UI,sans-serif}
*{box-sizing:border-box}
body{margin:0;min-width:375px;background:var(--paper);color:var(--ink);font:14px/1.55 var(--sans)}
.ttl{margin:0;padding:8px 24px;background:#fbf1df;color:var(--warn);font:12px var(--sans);border-bottom:1px solid var(--rule)}.ttl code{font:12px var(--mono);color:var(--ink);overflow-wrap:anywhere}.ttl[hidden]{display:none}
header{padding:20px 24px 8px}h1{margin:0;font-size:20px}header p{margin:4px 0 0;color:var(--mute)}
.grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;padding:12px 24px 96px}
.card{background:var(--card);border:1px solid var(--rule);border-radius:10px;padding:12px 14px;min-width:0}
.card.wide{grid-column:1/-1}.card h3{margin:0 0 8px;font:600 11px var(--mono);letter-spacing:.06em;text-transform:uppercase;color:var(--mute)}
.card[hidden]{display:none}
#flow{width:100%;height:auto}
.node rect{fill:#fff;stroke:var(--rule);stroke-width:1.5;rx:8}.node text{font:12px var(--sans);text-anchor:middle;dominant-baseline:middle}
.node.k-command rect{fill:#f1edfb}.node.k-verb rect{fill:#e9f6f0}.node.k-git rect{fill:#fcf3e6}.node.k-agent rect{fill:#eef3fd;stroke-dasharray:5 3}
.node.on rect{stroke:var(--accent);stroke-width:2.5}.node.on:not([data-kind]) rect{fill:var(--accent-bg)}
.legend{display:flex;flex-wrap:wrap;gap:4px 14px;margin-top:6px;font:11px var(--mono);color:var(--mute)}.legend[hidden]{display:none}
.legend i{display:inline-block;width:12px;height:12px;margin-right:5px;vertical-align:-2px;border:1.5px solid var(--rule);border-radius:3px}
.legend .k-command{background:#f1edfb}.legend .k-verb{background:#e9f6f0}.legend .k-git{background:#fcf3e6}.legend .k-agent{background:#eef3fd;border-style:dashed}
.edge line{stroke:var(--rule);stroke-width:2}.edge text{font:11px var(--mono);fill:var(--mute);text-anchor:middle;paint-order:stroke;stroke:var(--card);stroke-width:4px}
.edge.on line{stroke:var(--accent)}.edge.on text{fill:var(--accent)}
.pk.req{fill:var(--accent)}.pk.res{fill:var(--live)}.pk.err{fill:var(--bad)}
.kicker{font:12px var(--mono);color:var(--mute)}#st{margin:2px 0 6px;font-size:17px}#sb{margin:0}
.badge{display:inline-block;margin-top:8px;font:11px var(--mono);padding:1px 6px;border-radius:4px;background:#efede7;color:var(--mute)}
.badge.illustrative{background:#fbf1df;color:var(--warn)}.badge.side{background:var(--accent-bg);color:var(--accent);margin-left:4px}
.ui{display:flex;flex-direction:column;gap:6px;min-height:120px}
.bub{max-width:85%;padding:7px 11px;border-radius:12px;overflow-wrap:anywhere}.bub.u{align-self:flex-end;background:var(--ink);color:#fff}.bub.a{align-self:flex-start;background:#f1efe9}
.status{align-self:flex-start;color:var(--mute);font-style:italic}.bub.err{background:#fdecea;color:var(--bad)}
pre{margin:0;max-width:100%;font:12px/1.55 var(--mono);white-space:pre-wrap;overflow-wrap:anywhere}
.code{max-height:340px;overflow-x:hidden;overflow-y:auto}.ln{display:block;padding:0 8px}.ln.hl{background:var(--accent-bg);box-shadow:inset 3px 0 var(--accent)}
dl{margin:0;display:grid;grid-template-columns:auto minmax(0,1fr);gap:4px 12px}dt{color:var(--mute)}dd{margin:0;font-family:var(--mono);overflow-wrap:anywhere}
.player{position:fixed;inset:auto 0 0 0;display:flex;align-items:center;gap:8px;padding:10px 24px;background:var(--card);border-top:1px solid var(--rule)}
.player button{height:30px;min-width:34px;border:1px solid var(--rule);background:#fff;border-radius:7px;cursor:pointer}
#bar{flex:1;display:flex;gap:3px}#bar button{flex:1;height:6px;min-width:0;padding:0;border:0;border-radius:3px;background:var(--rule)}
#bar button.done{background:var(--mute)}#bar button.cur{background:var(--accent)}
#tabs{display:flex;flex-wrap:wrap;gap:4px;border-bottom:1px solid var(--rule);margin-bottom:6px}
#tabs button{border:0;background:none;padding:5px 9px;font:12px var(--mono);color:var(--mute);cursor:pointer;border-bottom:2px solid transparent}
#tabs button.on{color:var(--ink);border-color:var(--accent)}
@media (max-width:860px){.grid{grid-template-columns:1fr}}
@media (max-width:480px){.ttl,header{padding-left:12px;padding-right:12px}.grid{padding:12px 12px 96px}.player{padding:10px 12px}}
</style>
</head>
<body>
<p class="ttl" id="ttl" hidden></p>
<header><h1 id="title">Walkthrough</h1><p id="sub"></p></header>
<main class="grid">
  <section class="card wide" data-panel="flow"><h3>Dataflow</h3><svg id="flow" viewBox="0 0 760 220" role="img" aria-label="Dataflow"></svg><div class="legend" id="legend" hidden></div></section>
  <section class="card" data-panel="narration"><div class="kicker" id="count"></div><h2 id="st">Step</h2><p id="sb"></p><div id="badges"></div></section>
  <section class="card" data-panel="ui"><h3>What the user sees</h3><div class="ui" id="ui"></div></section>
  <section class="card" data-panel="wire"><h3>On the wire</h3><pre id="wire"></pre></section>
  <section class="card" data-panel="evidence"><h3>Measured</h3><dl id="ev"></dl></section>
  <section class="card wide" data-panel="code"><h3>Code</h3><nav id="tabs"></nav><pre class="code" id="code"></pre></section>
</main>
<footer class="player">
  <button type="button" id="prev" aria-label="Previous step">&#9664;</button>
  <button type="button" id="play">Play</button>
  <button type="button" id="next" aria-label="Next step">&#9654;</button>
  <div id="bar"></div>
</footer>

<!-- One <script type="text/plain" id="src-KEY"> per FILES entry: a trimmed copy of real source, HTML-escaped. -->
<script type="text/plain" id="src-api">
@PostMapping("/checkout")
public Receipt checkout(@RequestBody Cart cart) {
  validate(cart);
  // …
  return orders.save(cart.toOrder());
}
</script>
<script type="text/plain" id="src-repo">
public Receipt save(Order order) {
  jdbc.update(INSERT_ORDER, order.id(), order.total());
  return new Receipt(order.id());
}
</script>

<script>
(() => {
// ── Data: the only part a build replaces ──────────────────────────────
const TITLE = 'How a checkout request reaches the database';
const SUB = 'Illustrative skeleton. Replace every value below with what the repository shows.';
const EXPIRES = null; // `expires` from `artifact new`, or null for a durable page
const KEEP = ''; // `keep` from `artifact new`
const PANELS = ['narration', 'flow', 'ui', 'code', 'wire', 'evidence']; // drop the ones not chosen
const FILES = { api: { tab: 'CheckoutController.java' }, repo: { tab: 'OrderRepository.java' } };
const NODES = [
  { id: 'browser', x: 90, y: 110, label: 'Browser' },
  { id: 'api', x: 380, y: 110, label: 'CheckoutController' },
  { id: 'db', x: 670, y: 110, label: 'orders table' },
];
const EDGES = [
  { id: 'post', from: 'browser', to: 'api', label: 'POST /checkout' },
  { id: 'insert', from: 'api', to: 'db', label: 'INSERT' },
];
const STEPS = [
  { t: 'The user submits the cart', b: 'The browser sends one POST with the cart as JSON.',
    claim: { kind: 'illustrative' }, nodes: ['browser', 'api'], edges: ['post'], packets: [{ p: ['post'], c: 'req' }],
    ui: { user: 'Place order', status: 'Placing your order…' }, code: { f: 'api', m: ['@PostMapping("/checkout")'] },
    wire: 'POST /checkout HTTP/1.1\nContent-Type: application/json\n\n{"items":[…]}' },
  { t: 'The controller saves the order', b: 'After validation, the repository writes one row.',
    claim: { kind: 'illustrative' }, nodes: ['api', 'db'], edges: ['insert'], packets: [{ p: ['insert'], c: 'req' }],
    ui: { status: 'Placing your order…' }, code: { f: 'repo', m: [{ range: 'public Receipt save(Order order)' }] },
    evidence: [{ label: 'insert latency', value: '— ms', source: 'replace with a measured source' }] },
  { t: 'The receipt comes back', b: 'The controller returns the receipt; the page shows it.',
    claim: { kind: 'illustrative' }, nodes: ['browser', 'api'], edges: ['post'], packets: [{ p: ['-post'], c: 'res' }],
    ui: { reply: 'Order 1042 confirmed.' }, code: { f: 'api', m: ['return orders.save(cart.toOrder());'] },
    wire: 'HTTP/1.1 201 Created\nContent-Type: application/json\n\n{"orderId":"1042"}' },
];

// ── Player: keep as is ─────────────────────────────────────────────────
const $ = (id) => document.getElementById(id);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]);
const NS = 'http://www.w3.org/2000/svg';
const node = (id) => NODES.find((n) => n.id === id);
const unesc = (s) => { const t = document.createElement('textarea'); t.innerHTML = s; return t.value; };
const src = (f) => unesc($(`src-${f}`)?.textContent ?? '').replace(/^\n/, '').replace(/\s+$/, '');
let i = 0, timer = null, tab = Object.keys(FILES)[0];

document.title = TITLE; $('title').textContent = TITLE; $('sub').textContent = SUB;
if (EXPIRES) {
  const when = new Date(EXPIRES).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
  $('ttl').innerHTML = `Throwaway: this page is deleted after ${esc(when)}. Keep it with <code>${esc(KEEP)}</code>.`;
  $('ttl').hidden = false;
}
document.querySelectorAll('[data-panel]').forEach((el) => { el.hidden = !PANELS.includes(el.dataset.panel); });
const KINDS = { command: 'command', verb: 'my-command-tools verb', git: 'git / gh', agent: 'subagent' };
const kinds = Object.keys(KINDS).filter((k) => NODES.some((n) => n.kind === k));
if (kinds.length) { $('legend').innerHTML = kinds.map((k) => `<span><i class="k-${k}"></i>${esc(KINDS[k])}</span>`).join(''); $('legend').hidden = false; }
STEPS.forEach((_, k) => { const b = document.createElement('button'); b.type = 'button'; b.setAttribute('aria-label', `Step ${k + 1}`); b.onclick = () => go(k); $('bar').append(b); });

function drawFlow(s) {
  const svg = $('flow'); svg.replaceChildren();
  for (const e of EDGES) {
    const a = node(e.from), b = node(e.to), g = document.createElementNS(NS, 'g');
    g.setAttribute('class', `edge${s.edges?.includes(e.id) ? ' on' : ''}`);
    g.innerHTML = `<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}"/>`;
    svg.append(g);
  }
  const labels = EDGES.map((e) => {
    const a = node(e.from), b = node(e.to), g = document.createElementNS(NS, 'g');
    g.setAttribute('class', `edge${s.edges?.includes(e.id) ? ' on' : ''}`);
    g.innerHTML = `<text x="${(a.x + b.x) / 2}" y="${(a.y + b.y) / 2 - 10}">${esc(e.label)}</text>`;
    return g;
  });
  for (const n of NODES) {
    const g = document.createElementNS(NS, 'g'), w = Math.max(110, n.label.length * 7.5 + 24);
    g.setAttribute('class', `node${n.kind ? ` k-${n.kind}` : ''}${s.nodes?.includes(n.id) ? ' on' : ''}`);
    if (n.kind) g.dataset.kind = n.kind;
    g.innerHTML = `<rect x="${n.x - w / 2}" y="${n.y - 20}" width="${w}" height="40"/><text x="${n.x}" y="${n.y}">${esc(n.label)}</text>`;
    svg.append(g);
  }
  svg.append(...labels);
  for (const pk of s.packets ?? []) {
    const pts = pk.p.map((ref) => { const rev = ref.startsWith('-'), e = EDGES.find((x) => x.id === ref.replace('-', '')); const a = node(e.from), b = node(e.to); return rev ? [b, a] : [a, b]; });
    const d = pts.map(([a, b], k) => `${k ? 'L' : 'M'}${a.x} ${a.y} L${b.x} ${b.y}`).join(' ');
    const c = document.createElementNS(NS, 'circle'); c.setAttribute('r', 6); c.setAttribute('class', `pk ${pk.c || 'req'}`);
    c.innerHTML = `<animateMotion dur="${0.9 * pts.length}s" repeatCount="indefinite" path="${d}"/>`;
    svg.append(c);
  }
}

function drawUi() {
  const out = [];
  for (let k = 0; k <= i; k++) {
    const u = STEPS[k].ui; if (!u) continue;
    if (u.user) out.push(`<div class="bub u">${esc(u.user)}</div>`);
    if (u.reply) out.push(`<div class="bub a">${esc(u.reply)}</div>`);
    if (u.error) out.push(`<div class="bub a err">${esc(u.error)}</div>`);
  }
  const st = STEPS[i].ui?.status; if (st) out.push(`<div class="status">${esc(st)}</div>`);
  $('ui').innerHTML = out.join('');
}

function lit(lines, marks) {
  const on = new Set();
  for (const m of marks ?? []) {
    const needle = typeof m === 'string' ? m : m.range, start = lines.findIndex((l) => l.includes(needle));
    if (start < 0) { console.warn('marker not found:', needle); continue; }
    on.add(start);
    if (typeof m === 'object') {
      let depth = 0, opened = false;
      for (let k = start; k < lines.length; k++) {
        on.add(k);
        for (const ch of lines[k]) { if (ch === '{') { depth++; opened = true; } else if (ch === '}') depth--; }
        if (opened && depth <= 0) break;
      }
    }
  }
  return on;
}

function drawCode(s) {
  if (s.code?.f) tab = s.code.f;
  $('tabs').innerHTML = Object.entries(FILES).map(([k, f]) => `<button class="${k === tab ? 'on' : ''}" data-f="${k}">${esc(f.tab)}</button>`).join('');
  $('tabs').querySelectorAll('button').forEach((b) => { b.onclick = () => { tab = b.dataset.f; drawCode({}); }; });
  const lines = src(tab).split('\n'), on = s.code?.f === tab ? lit(lines, s.code.m) : new Set();
  $('code').innerHTML = lines.map((l, k) => `<span class="ln${on.has(k) ? ' hl' : ''}">${esc(l) || ' '}</span>`).join('');
  // Scroll the code panel alone; scrollIntoView would also move the page off the dataflow.
  const box = $('code'), hl = box.querySelector('.hl');
  if (hl) box.scrollTop += hl.getBoundingClientRect().top - box.getBoundingClientRect().top - box.clientHeight / 3;
}

function go(k) {
  i = Math.max(0, Math.min(STEPS.length - 1, k));
  const s = STEPS[i];
  $('count').textContent = `Step ${i + 1} of ${STEPS.length}`;
  $('st').textContent = s.t; $('sb').innerHTML = s.b;
  const kind = s.claim?.kind ?? 'illustrative';
  $('badges').innerHTML = `<span class="badge ${kind}" title="${esc(s.claim?.ref ?? '')}">${esc(kind)}${s.claim?.ref ? ` · ${esc(s.claim.ref)}` : ''}</span>`
    + (s.side ? `<span class="badge side">${s.side === 'a' ? 'before' : 'after'}</span>` : '');
  if (PANELS.includes('flow')) drawFlow(s);
  if (PANELS.includes('ui')) drawUi();
  if (PANELS.includes('code')) drawCode(s);
  if (PANELS.includes('wire')) $('wire').textContent = s.wire ?? '(nothing crosses the wire at this step)';
  if (PANELS.includes('evidence')) $('ev').innerHTML = (s.evidence ?? []).map((e) => `<dt>${esc(e.label)}</dt><dd title="${esc(e.source)}">${esc(e.value)}</dd>`).join('') || '<dt>—</dt><dd>no measurement for this step</dd>';
  [...$('bar').children].forEach((b, k) => { b.className = k < i ? 'done' : k === i ? 'cur' : ''; });
}

function play() {
  if (timer) { clearInterval(timer); timer = null; $('play').textContent = 'Play'; return; }
  $('play').textContent = 'Pause';
  timer = setInterval(() => { if (i >= STEPS.length - 1) play(); else go(i + 1); }, 3200);
}
$('prev').onclick = () => go(i - 1); $('next').onclick = () => go(i + 1); $('play').onclick = play;
addEventListener('keydown', (e) => { if (e.key === 'ArrowRight') go(i + 1); if (e.key === 'ArrowLeft') go(i - 1); if (e.key === ' ') { e.preventDefault(); play(); } });
go(0);
})();
</script>
</body>
</html>
```
