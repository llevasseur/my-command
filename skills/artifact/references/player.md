# /artifact reference — the player skeleton

Start every build from this file. It is one self-contained HTML page: a step player (scrubber,
play/pause, prev/next, arrow keys and space) that drives every panel from one `STEPS` array.
The example data — a checkout request reaching a database — is a placeholder; a build replaces
everything under `Data` and keeps everything under `Player`.

## How the skeleton is put together

- **`PANELS`** lists the panels this build shows. A card whose `data-panel` is not listed is
  hidden, and the grid closes the gap. A column left with no card is hidden too. `compare` has no card of its own: it marks steps with
  `side: 'a' | 'b'`, and the narration card shows a `before` or `after` badge.
- **`FILES`** maps a key to a tab name. Each key has a matching
  `<script type="text/plain" id="src-KEY">` holding a trimmed, HTML-escaped copy of real source,
  and beside it `<script type="text/plain" id="full-KEY">` holding the whole file, escaped the
  same way. The code panel shows the excerpt, each line in full, and folds the lines between two
  quoted ones behind a toggle that expands them in place and collapses them again. A step whose
  marker sits in a fold opens it. A key with no `full-KEY` block shows its excerpt as written,
  with nothing to expand.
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
- **Boxes link to their pages** when the page carries a
  `<script type="application/json" id="node-links">` block mapping node ids to hrefs. A linked
  box is a focusable SVG link that grows slightly on hover or focus. Inside a frame it does not
  navigate itself: it posts `{ mcFollow: '#/<page>', mcStep: <n> }` to the page that embeds it,
  which follows the link and can reopen this step on the way back. In this repository `node
  scripts/build-guide.mjs` writes the block from each node's `kind` and label, so never write it
  by hand.
- **The current step is in the URL** as `#s=<n>`, counted from 1. The page opens at that step,
  and every step change rewrites it, so the browser's Back button returns to the step a reader
  left.
- **`BACK`** is `{ href, label }` for the page this one returns to, or `null`. When it is set
  and the page is not inside a frame, the header shows a link with that label, and Escape
  follows it.
- **The page fits the screen from 700×600px up.** There the body is a grid as tall as the
  viewport and the page never scrolls. `.stage` holds the dataflow over the code and takes the
  wide column; `.side` holds narration, the user's view, the wire and the evidence. The
  dataflow has the largest cell, and the root font size grows with the viewport, so the page
  fills a large monitor. A screen taller than it is wide stacks the dataflow across the top,
  and a short wide one gives the side column more width. A panel with more content than its
  cell scrolls inside its card: the code scrolls to the lit line and the user's view to its
  newest bubble. The code card is the one panel expected to overflow, since an expanded fold
  can hold a whole file, so it scrolls vertically and never sideways. Keep a step body near
  400 characters so narration fits without scrolling.
- **Below that size, and inside a frame, the page scrolls.** `body` holds `min-width:375px`,
  so nothing is laid out narrower than a small phone, and the grid drops to one column under
  860px. Code, wire frames and evidence values wrap inside their card (`white-space:pre-wrap`
  with `overflow-wrap:anywhere`) instead of scrolling sideways, so a long line or URL never
  pushes a card past the screen. Keep those rules when you restyle a build.
- **Motion runs on the compositor.** Anything that moves animates `transform` or `opacity`
  through CSS or `element.animate()`, never SVG `<animate…>`, a per-frame script, or a layout
  property, so a page holds 60 fps and does no layout or paint between steps. Packets are HTML
  dots laid over the SVG and cycle until the step changes. They pause when the dataflow is off
  screen and hold still at their destination under reduced motion. A step change fades colours
  for 250ms and moves the code highlight without rebuilding the panel. `node
  scripts/build-guide.mjs --check` fails on a page in the guide that breaks this rule, and a
  build copies this skeleton's `<style>` and player into every kept walkthrough.
- **Light and dark.** Every colour is a variable on `:root`, with the dark values under
  `[data-theme="dark"]`; add a colour as a variable with both values, never as a literal. The
  page starts in the theme saved under the `mc-guide-theme` storage key, which the guide
  shares, and otherwise in the system's. The header button switches and saves it. Inside a
  frame the button is hidden, and the page follows that storage key and a
  `{ mcTheme: 'dark' | 'light' }` message from the page that embeds it.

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
  marker. Write `STEPS` as one JSON object per line, so a script can move each `ref` when the
  file it cites shifts. The guide checks every excerpt line and marker against its source, so
  quote lines as they are and mark only text that occurs in them. In this repository, leave out
  the `full-KEY` blocks: `node scripts/build-guide.mjs` writes the whole file each key quotes
  beside its excerpt, and refreshes it on every build.
- **`ui`**: `user` is the invocation, and `status` is the step marker the run writes on
  entering that step, such as `STEP 2/8`. `reply` is the closing report ending in
  `RETURN /<name>`. Example values, such as a PR number or a branch name, are marked as
  examples in the step body.
- **`BACK`**: `{ href: '../index.html#/<name>', label: 'Back to guide' }`, the command's guide
  page, for a walkthrough kept in the guide.
- **Output**: a walkthrough the repository keeps is written with `--out`, so the page has no
  expiry banner. This repository keeps one per command at
  `docs/guide/walkthroughs/<name>.html`, and the guide embeds it on that command's page and
  links to it full screen in the same tab.
  `pnpm check:guide` fails when a command has no walkthrough there.

## The skeleton

```html
<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>How a checkout request reaches the database</title>
<script>
// Runs before first paint: the theme the guide saved, else the system's, and whether a frame holds this page.
(() => {
  const root = document.documentElement;
  let saved = null;
  try { saved = localStorage.getItem('mc-guide-theme'); } catch {}
  root.dataset.theme = saved === 'dark' || saved === 'light' ? saved : matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  if (self !== top) root.classList.add('embedded');
})();
</script>
<style>
:root{--ink:#1d1d1f;--mute:#6b6b70;--rule:#e3e1db;--paper:#f6f5f1;--card:#fff;--chip:#f1efe9;--accent:#2b59e0;--accent-bg:#edf1fd;--live:#0b8a5e;--warn:#b8740b;--warn-bg:#fbf1df;--bad:#c0392b;--bad-bg:#fdecea;--me:#1d1d1f;--me-ink:#fff;--k-command:#f1edfb;--k-verb:#e9f6f0;--k-git:#fcf3e6;--k-agent:#eef3fd;--mono:ui-monospace,SFMono-Regular,Menlo,monospace;--sans:system-ui,-apple-system,Segoe UI,sans-serif;color-scheme:light}
[data-theme="dark"]{--ink:#e8ecf6;--mute:#97a2ba;--rule:#343d5c;--paper:#0e1220;--card:#161b2c;--chip:#222a41;--accent:#8fb0ff;--accent-bg:#1b2a55;--live:#3fb950;--warn:#d29922;--warn-bg:#33270d;--bad:#f85149;--bad-bg:#3a1618;--me:#8fb0ff;--me-ink:#0e1220;--k-command:#2b2350;--k-verb:#13342a;--k-git:#3a2b12;--k-agent:#17284c;color-scheme:dark}
*{box-sizing:border-box}
html{font-size:14px}
body{margin:0;min-width:375px;background:var(--paper);color:var(--ink);font:1rem/1.55 var(--sans)}
.ttl{margin:0;padding:8px 24px;background:var(--warn-bg);color:var(--warn);font:.857rem var(--sans);border-bottom:1px solid var(--rule)}.ttl code{font:.857rem var(--mono);color:var(--ink);overflow-wrap:anywhere}
.top{display:flex;flex-wrap:wrap;align-items:flex-start;gap:8px 12px;padding:16px 24px 4px}
.heads{flex:1 1 240px;min-width:0}h1{margin:0;font-size:1.43rem}#sub{margin:4px 0 0;color:var(--mute)}
.tool{flex:none;display:inline-flex;align-items:center;gap:6px;height:2.15rem;padding:0 .8rem;border:1px solid var(--rule);border-radius:7px;background:var(--card);color:var(--ink);font:.857rem var(--sans);text-decoration:none;cursor:pointer}
.tool:hover{border-color:var(--accent);color:var(--accent)}.embedded .tool{display:none}
.grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;padding:12px 24px 96px}
.stage,.side{display:contents}
.card{background:var(--card);border:1px solid var(--rule);border-radius:10px;padding:12px 14px;min-width:0}
.card.wide{grid-column:1/-1}[data-panel="code"]{order:1}
.card h3{margin:0 0 8px;font:600 .786rem var(--mono);letter-spacing:.06em;text-transform:uppercase;color:var(--mute)}
#flow{display:block;width:100%;height:auto}
.node rect{fill:var(--card);stroke:var(--rule);stroke-width:1.5;rx:8}.node text{font:12px var(--sans);fill:var(--ink);text-anchor:middle;dominant-baseline:middle}
.node.k-command rect{fill:var(--k-command)}.node.k-verb rect{fill:var(--k-verb)}.node.k-git rect{fill:var(--k-git)}.node.k-agent rect{fill:var(--k-agent);stroke-dasharray:5 3}
.node.on rect{stroke:var(--accent);stroke-width:2.5}.node.on:not([data-kind]) rect{fill:var(--accent-bg)}
/* A box with a page of its own is a link: it grows a little under the pointer or keyboard focus. */
.nlink{cursor:pointer;outline:none}.nlink .node{transform-box:fill-box;transform-origin:center;transition:transform .15s}
.nlink:hover .node,.nlink:focus-visible .node{transform:scale(1.06)}.nlink:focus-visible rect{stroke:var(--accent);stroke-width:2.5}
.legend{display:flex;flex-wrap:wrap;gap:4px 14px;margin-top:6px;font:.786rem var(--mono);color:var(--mute)}
.legend i{display:inline-block;width:12px;height:12px;margin-right:5px;vertical-align:-2px;border:1.5px solid var(--rule);border-radius:3px}
.legend .k-command{background:var(--k-command)}.legend .k-verb{background:var(--k-verb)}.legend .k-git{background:var(--k-git)}.legend .k-agent{background:var(--k-agent);border-style:dashed}
.edge line{stroke:var(--rule);stroke-width:2}.edge text{font:11px var(--mono);fill:var(--mute);text-anchor:middle;paint-order:stroke;stroke:var(--card);stroke-width:4px}
.edge.on line{stroke:var(--accent)}.edge.on text{fill:var(--accent)}
/* Packets: HTML dots over the SVG, moved by transform alone (see placePackets). */
[data-panel="flow"]{position:relative}.pkts{position:absolute;inset:0;pointer-events:none}
.pk{position:absolute;left:0;top:0;border-radius:50%;will-change:transform}.pk.req{background:var(--accent)}.pk.res{background:var(--live)}.pk.err{background:var(--bad)}
.kicker{font:.857rem var(--mono);color:var(--mute)}#st{margin:2px 0 6px;font-size:1.214rem;line-height:1.3}#sb{margin:0}
#sb code{font:.9em var(--mono);overflow-wrap:anywhere}
.badge{display:inline-block;margin-top:8px;font:.786rem var(--mono);padding:1px 6px;border-radius:4px;background:var(--chip);color:var(--mute);overflow-wrap:anywhere}
.badge.illustrative{background:var(--warn-bg);color:var(--warn)}.badge.side{background:var(--accent-bg);color:var(--accent);margin-left:4px}
.ui{display:flex;flex-direction:column;gap:6px;min-height:120px}
.bub{max-width:85%;padding:7px 11px;border-radius:12px;overflow-wrap:anywhere}.bub.u{align-self:flex-end;background:var(--me);color:var(--me-ink)}.bub.a{align-self:flex-start;background:var(--chip)}
.status{align-self:flex-start;color:var(--mute);font-style:italic}.bub.err{background:var(--bad-bg);color:var(--bad)}
pre{margin:0;max-width:100%;font:.857rem/1.55 var(--mono);white-space:pre-wrap;overflow-wrap:anywhere}
.code{max-height:340px;overflow-x:hidden;overflow-y:auto;overscroll-behavior:contain}.ln{display:block;padding:0 8px}.ln.x{box-shadow:inset 2px 0 var(--rule)}.ln.hl{background:var(--accent-bg);box-shadow:inset 3px 0 var(--accent)}
.fold{display:block;width:100%;margin:1px 0;padding:0 8px;border:0;border-radius:4px;background:var(--chip);color:var(--mute);font:inherit;text-align:left;cursor:pointer}.fold:hover,.fold:focus-visible{color:var(--accent)}
dl{margin:0;display:grid;grid-template-columns:auto minmax(0,1fr);gap:4px 12px}dt{color:var(--mute)}dd{margin:0;font-family:var(--mono);overflow-wrap:anywhere}
.player{position:fixed;inset:auto 0 0 0;display:flex;align-items:center;gap:8px;padding:10px 24px;background:var(--card);border-top:1px solid var(--rule)}
.player button{height:2.15rem;min-width:2.45rem;border:1px solid var(--rule);background:var(--card);color:var(--ink);font:inherit;border-radius:7px;cursor:pointer}
#bar{flex:1;display:flex;gap:3px}#bar button{flex:1;height:6px;min-width:0;padding:0;border:0;border-radius:3px;background:var(--rule)}
#bar button.done{background:var(--mute)}#bar button.cur{background:var(--accent)}
#tabs{display:flex;flex-wrap:wrap;gap:4px;border-bottom:1px solid var(--rule);margin-bottom:6px}
#tabs button{border:0;background:none;padding:5px 9px;font:.857rem var(--mono);color:var(--mute);cursor:pointer;border-bottom:2px solid transparent}
#tabs button.on{color:var(--ink);border-color:var(--accent)}
/* A step change fades colours for 250ms; between steps nothing repaints. */
.node rect,.edge line{transition:stroke .25s,fill .25s}.edge text{transition:fill .25s}.ln{transition:background-color .25s,box-shadow .25s}#bar button{transition:background-color .25s}#tabs button{transition:color .15s,border-color .15s}
@media (prefers-reduced-motion:reduce){.node rect,.edge line,.edge text,.ln,#bar button,#tabs button,.nlink .node{transition:none}}
@media (max-width:860px){.grid{grid-template-columns:1fr}}
@media (max-width:480px){.ttl,.top{padding-left:12px;padding-right:12px}.grid{padding:12px 12px 96px}.player{padding:10px 12px}}
/* Fit: outside a frame, from tablet size up, every panel shows at once and the page never scrolls. */
@media (min-width:700px) and (min-height:600px){
html:not(.embedded){font-size:clamp(13px,calc(5px + .4vw + .4vh),22px)}
html:not(.embedded) body{height:100dvh;overflow:hidden;display:grid;grid-template-columns:minmax(0,1fr);grid-template-rows:auto auto minmax(0,1fr) auto}
html:not(.embedded) .ttl{grid-row:1}
html:not(.embedded) .top{grid-row:2;flex-wrap:nowrap;align-items:center;padding:.6rem 1rem .15rem}
html:not(.embedded) .heads{display:flex;align-items:baseline;gap:.9rem}
html:not(.embedded) h1{flex:none;max-width:70%;font-size:1.25rem}
html:not(.embedded) #sub{margin:0}
html:not(.embedded) h1,html:not(.embedded) #sub{white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
html:not(.embedded) .grid{grid-row:3;grid-template-columns:minmax(0,2.2fr) minmax(0,1fr);grid-template-rows:minmax(0,1fr);gap:.7rem;padding:.5rem 1rem .6rem;min-height:0}
html:not(.embedded) .grid.solo{grid-template-columns:minmax(0,1fr)}
html:not(.embedded) :is(.stage,.side){display:grid;grid-template-columns:minmax(0,1fr);grid-auto-rows:minmax(0,1fr);gap:.7rem;min-width:0;min-height:0}
html:not(.embedded) .card{grid-column:auto;grid-row:span 4;display:grid;grid-template-columns:minmax(0,1fr);grid-template-rows:auto minmax(0,1fr);min-height:0;overflow:hidden;padding:.75rem .9rem}
html:not(.embedded) [data-panel="flow"]{grid-row:span 6}
html:not(.embedded) [data-panel="narration"]{grid-row:span 5}
html:not(.embedded) [data-panel="flow"]{grid-template-rows:auto minmax(0,1fr) auto}
html:not(.embedded) [data-panel="code"]{grid-template-rows:auto auto minmax(0,1fr)}
html:not(.embedded) [data-panel="narration"]{display:block;overflow-y:auto}
html:not(.embedded) #flow{height:100%}
html:not(.embedded) :is(.ui,.code,#wire,#ev){min-height:0;max-height:none;overflow-y:auto}
html:not(.embedded) .ui{gap:.3rem;font-size:.93rem}
html:not(.embedded) .bub{max-width:92%;padding:.3rem .7rem}
html:not(.embedded) .player{grid-row:4;position:static;padding:.5rem 1rem}
}
/* Short, wide screens: a wider side column. */
@media (min-width:700px) and (min-height:600px) and (max-height:720px){
html:not(.embedded) .grid{grid-template-columns:minmax(0,1.5fr) minmax(0,1fr)}
html:not(.embedded) [data-panel="narration"]{grid-row:span 4}
html:not(.embedded) .top{padding-top:.4rem}
html:not(.embedded) .card{padding:.55rem .8rem}
html:not(.embedded) .card h3{margin-bottom:.3rem}
}
/* A screen taller than it is wide stacks: the dataflow across the top, narration beside the user's view, code across the bottom. */
@media (min-width:700px) and (min-height:600px) and (max-aspect-ratio:1/1){
html:not(.embedded) .grid{grid-template-columns:minmax(0,1.2fr) minmax(0,1fr);grid-template-rows:minmax(0,1.6fr) minmax(0,1.2fr);grid-auto-rows:minmax(0,1.1fr)}
html:not(.embedded) :is(.stage,.side){display:contents}
html:not(.embedded) .card{grid-row:auto}
html:not(.embedded) .card.wide{grid-column:1/-1}
}
/* Last, so a hidden element stays hidden under every display rule above. */
[hidden],html:not(.embedded) [hidden]{display:none}
</style>
</head>
<body>
<p class="ttl" id="ttl" hidden></p>
<header class="top">
  <a class="tool" id="back" href="./" hidden><span aria-hidden="true">&#8592;</span><span id="backLabel">Back</span></a>
  <div class="heads"><h1 id="title">Walkthrough</h1><p id="sub"></p></div>
  <button type="button" class="tool" id="theme">Theme</button>
</header>
<main class="grid">
  <div class="stage">
    <section class="card wide" data-panel="flow"><h3>Dataflow</h3><svg id="flow" viewBox="0 0 760 220" role="img" aria-label="Dataflow"></svg><div class="legend" id="legend" hidden></div></section>
    <section class="card wide" data-panel="code"><h3>Code</h3><nav id="tabs"></nav><pre class="code" id="code"></pre></section>
  </div>
  <div class="side">
    <section class="card" data-panel="narration"><div class="kicker" id="count"></div><h2 id="st">Step</h2><p id="sb"></p><div id="badges"></div></section>
    <section class="card" data-panel="ui"><h3>What the user sees</h3><div class="ui" id="ui"></div></section>
    <section class="card" data-panel="wire"><h3>On the wire</h3><pre id="wire"></pre></section>
    <section class="card" data-panel="evidence"><h3>Measured</h3><dl id="ev"></dl></section>
  </div>
</main>
<footer class="player">
  <button type="button" id="prev" aria-label="Previous step">&#9664;</button>
  <button type="button" id="play">Play</button>
  <button type="button" id="next" aria-label="Next step">&#9654;</button>
  <div id="bar"></div>
</footer>

<!-- One <script type="text/plain" id="src-KEY"> per FILES entry: a trimmed copy of real source, HTML-escaped. Beside it, id="full-KEY" holds the whole file, so each elision expands in place. -->
<script type="text/plain" id="src-api">
@PostMapping("/checkout")
public Receipt checkout(@RequestBody Cart cart) {
  validate(cart);
  // …
  return orders.save(cart.toOrder());
}
</script>
<script type="text/plain" id="full-api">
@PostMapping("/checkout")
public Receipt checkout(@RequestBody Cart cart) {
  validate(cart);
  cart.applyDiscounts(pricing);
  inventory.reserve(cart.items());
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
const BACK = null; // { href, label } for the page this one returns to, or null for no way back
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
// The whole file an excerpt quotes, when the page carries one, with include tags dropped as a reader sees it.
const TAG = /<!-- \/?include(?:-block)?(?:: [^>]+)? -->/g;
const wholes = {};
const whole = (f) => {
  if (!(f in wholes)) {
    const el = $(`full-${f}`);
    wholes[f] = el ? unesc(el.textContent).replace(/^\n/, '').replace(/\n$/, '').split('\n').map((l) => l.replace(TAG, '')) : null;
  }
  return wholes[f];
};
const open = new Set(); // folds the reader has expanded, keyed `<tab>:<first hidden line>`
let i = 0, timer = null, tab = Object.keys(FILES)[0], drawn = {};

document.title = TITLE; $('title').textContent = TITLE; $('sub').textContent = SUB;
if (EXPIRES) {
  const when = new Date(EXPIRES).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
  $('ttl').innerHTML = `Throwaway: this page is deleted after ${esc(when)}. Keep it with <code>${esc(KEEP)}</code>.`;
  $('ttl').hidden = false;
}
document.querySelectorAll('[data-panel]').forEach((el) => { el.hidden = !PANELS.includes(el.dataset.panel); });
const cols = [...document.querySelectorAll('.stage, .side')];
for (const col of cols) col.hidden = [...col.children].every((card) => card.hidden);
document.querySelector('.grid').classList.toggle('solo', cols.some((col) => col.hidden));

const root = document.documentElement, THEME_KEY = 'mc-guide-theme'; // the guide reads and writes the same key
const saved = () => { try { return localStorage.getItem(THEME_KEY); } catch { return null; } };
const paint = (theme) => {
  const dark = theme === 'dark';
  root.dataset.theme = dark ? 'dark' : 'light';
  $('theme').textContent = dark ? 'Light' : 'Dark';
  $('theme').setAttribute('aria-label', `Switch to ${dark ? 'light' : 'dark'} theme`);
};
$('theme').onclick = () => { const next = root.dataset.theme === 'dark' ? 'light' : 'dark'; try { localStorage.setItem(THEME_KEY, next); } catch {} paint(next); };
addEventListener('storage', (e) => { if (e.key === THEME_KEY && e.newValue) paint(e.newValue); });
// A page that embeds this one posts { mcTheme } when its own theme changes.
addEventListener('message', (e) => { const theme = e.data?.mcTheme; if (theme === 'dark' || theme === 'light') paint(theme); });
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', (e) => { if (!saved()) paint(e.matches ? 'dark' : 'light'); });
paint(root.dataset.theme);
if (BACK && !root.classList.contains('embedded')) { $('back').href = BACK.href; $('back').title = `${BACK.label} (Esc)`; $('backLabel').textContent = BACK.label; $('back').hidden = false; }
// The page each box opens, keyed by node id, from a `node-links` block a build writes into the page.
const LINKS = (() => { try { return JSON.parse($('node-links')?.textContent || '{}'); } catch { return {}; } })();
const KINDS = { command: 'command', verb: 'my-command-tools verb', git: 'git / gh', agent: 'subagent' };
const kinds = Object.keys(KINDS).filter((k) => NODES.some((n) => n.kind === k));
if (kinds.length) { $('legend').innerHTML = kinds.map((k) => `<span><i class="k-${k}"></i>${esc(KINDS[k])}</span>`).join(''); $('legend').hidden = false; }
STEPS.forEach((_, k) => { const b = document.createElement('button'); b.type = 'button'; b.setAttribute('aria-label', `Step ${k + 1}`); b.onclick = () => go(k); $('bar').append(b); });

// Motion. Everything that moves animates transform or opacity only, through the Web Animations API,
// so the compositor runs it and the main thread does no layout or paint while it plays.
const still = matchMedia('(prefers-reduced-motion: reduce)');
const EASE = 'cubic-bezier(0.22, 1, 0.36, 1)';
const enter = (els, from) => { if (still.matches) return; for (const el of els) el.animate([from, { opacity: 1, transform: 'none' }], { duration: 250, easing: EASE }); };

// The flow is drawn once; a step only moves the `on` class, and CSS fades the colours.
const flowEl = { nodes: {}, edges: {} };
if (PANELS.includes('flow')) {
  const svg = $('flow'), labels = [];
  for (const e of EDGES) {
    const a = node(e.from), b = node(e.to), line = document.createElementNS(NS, 'g'), label = document.createElementNS(NS, 'g');
    line.setAttribute('class', 'edge'); line.innerHTML = `<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}"/>`;
    label.setAttribute('class', 'edge'); label.innerHTML = `<text x="${(a.x + b.x) / 2}" y="${(a.y + b.y) / 2 - 10}">${esc(e.label)}</text>`;
    svg.append(line); labels.push(label); flowEl.edges[e.id] = [line, label];
  }
  for (const n of NODES) {
    const g = document.createElementNS(NS, 'g'), w = Math.max(110, n.label.length * 7.5 + 24);
    g.setAttribute('class', `node${n.kind ? ` k-${n.kind}` : ''}`);
    if (n.kind) g.dataset.kind = n.kind;
    g.innerHTML = `<rect x="${n.x - w / 2}" y="${n.y - 20}" width="${w}" height="40"/><text x="${n.x}" y="${n.y}">${esc(n.label)}</text>`;
    flowEl.nodes[n.id] = g;
    const href = LINKS[n.id];
    if (!href) { svg.append(g); continue; }
    const a = document.createElementNS(NS, 'a');
    a.setAttribute('class', 'nlink'); a.setAttribute('href', href); a.setAttribute('target', '_top');
    a.innerHTML = `<title>Open the ${esc(n.label)} page</title>`;
    // In a frame, the page that embeds this one follows the link, so it can reopen this step on the way back.
    a.addEventListener('click', (e) => {
      if (!root.classList.contains('embedded') || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      e.preventDefault();
      parent.postMessage({ mcFollow: href.slice(href.indexOf('#')), mcStep: i + 1 }, '*');
    });
    a.append(g); svg.append(a);
  }
  svg.append(...labels);
}

// Packets are HTML dots over the SVG, not SVG animation: an SVG child cannot get its own
// compositor layer, so animating one repaints the whole diagram every frame. Each dot's
// keyframes are the path's corners in pixels, timed by distance so it moves at one speed.
const LOOPS = Infinity; // a step's packets cycle until the step changes
const layer = document.createElement('div');
layer.className = 'pkts'; layer.setAttribute('aria-hidden', 'true');
let packets = [], anims = [], seen = true;
function placePackets(keepTime) {
  const t = keepTime ? anims[0]?.currentTime ?? 0 : 0;
  for (const a of anims) a.cancel();
  anims = []; layer.replaceChildren();
  const m = $('flow').getScreenCTM(), r = layer.getBoundingClientRect();
  if (!m || !packets.length || !r.width) return;
  const at = (n) => [m.a * n.x + m.e - r.left, m.d * n.y + m.f - r.top], size = 12 * m.a;
  for (const pk of packets) {
    const pts = [];
    for (const ref of pk.p) {
      const e = EDGES.find((x) => x.id === ref.replace('-', '')), ends = [node(e.from), node(e.to)];
      if (ref.startsWith('-')) ends.reverse();
      for (const n of ends) if (pts.at(-1) !== n) pts.push(n);
    }
    const px = pts.map(at), dist = [0];
    for (let k = 1; k < px.length; k++) dist.push(dist[k - 1] + Math.hypot(px[k][0] - px[k - 1][0], px[k][1] - px[k - 1][1]));
    const total = dist.at(-1) || 1, dot = document.createElement('i');
    dot.className = `pk ${pk.c || 'req'}`;
    Object.assign(dot.style, { width: `${size}px`, height: `${size}px`, margin: `${-size / 2}px 0 0 ${-size / 2}px` });
    layer.append(dot);
    const frames = px.map(([x, y], k) => ({ transform: `translate(${x}px,${y}px)`, offset: dist[k] / total }));
    if (still.matches) { dot.style.transform = frames.at(-1).transform; continue; }
    const a = dot.animate(frames, { duration: 900 * pk.p.length, iterations: LOOPS, easing: 'linear' });
    a.currentTime = t;
    if (!seen) a.pause();
    anims.push(a);
  }
}
if (PANELS.includes('flow')) {
  $('flow').after(layer);
  let queued = false;
  new ResizeObserver(() => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; placePackets(true); }); } }).observe($('flow'));
  // Off screen, in a hidden tab, or in a closed panel of the page that frames this one, the dots stop.
  new IntersectionObserver(([e]) => {
    seen = e.isIntersecting;
    for (const a of anims) if (!seen) a.pause(); else if (a.playState === 'paused') a.play();
  }).observe($('flow'));
  still.addEventListener('change', () => placePackets(false));
}

function drawFlow(s) {
  for (const [id, g] of Object.entries(flowEl.nodes)) g.classList.toggle('on', !!s.nodes?.includes(id));
  for (const [id, gs] of Object.entries(flowEl.edges)) for (const g of gs) g.classList.toggle('on', !!s.edges?.includes(id));
  packets = s.packets ?? [];
  placePackets(false);
}

let shownUi = 0;
function drawUi() {
  const out = [];
  for (let k = 0; k <= i; k++) {
    const u = STEPS[k].ui; if (!u) continue;
    if (u.user) out.push(`<div class="bub u">${esc(u.user)}</div>`);
    if (u.reply) out.push(`<div class="bub a">${esc(u.reply)}</div>`);
    if (u.error) out.push(`<div class="bub a err">${esc(u.error)}</div>`);
  }
  const st = STEPS[i].ui?.status; if (st) out.push(`<div class="status">${esc(st)}</div>`);
  const box = $('ui'), had = shownUi;
  box.innerHTML = out.join('');
  shownUi = box.querySelectorAll('.bub').length;
  // A bubble this step added rises in; stepping back removes without motion.
  if (shownUi > had) enter([...box.querySelectorAll('.bub')].slice(had), { opacity: 0, transform: 'translateY(8px) scale(0.97)' });
  box.scrollTop = box.scrollHeight;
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

// The rows a tab shows. With a full copy, each excerpt line is found in the file in order and shown
// whole, and every run of lines between two shown ones folds behind a toggle; blank-only runs stay
// open between lines and drop at the edges. Without one, the excerpt shows as written.
const views = {};
function view(f) {
  if (!views[f]) views[f] = buildView(f);
  return views[f];
}
function buildView(f) {
  const ex = src(f).split('\n'), all = whole(f);
  if (!all) return { lines: ex, rows: ex.map((_, k) => ({ k })) };
  const shown = new Set();
  let pos = 0;
  for (const l of ex) {
    const want = l.replace(/\s*…+\s*$/, '').replace(/^…\s+/, '').replace(TAG, '').replace(/<!--[^>]*$/, '').trim();
    if (!want || /^(\/\/|#|<!--)\s*…/.test(l.trim())) continue;
    let k = all.findIndex((t, n) => n >= pos && t.includes(want));
    if (k < 0) k = all.findIndex((t) => t.includes(want));
    if (k >= 0) { shown.add(k); pos = k + 1; }
  }
  if (!shown.size) return { lines: all, rows: all.map((_, k) => ({ k })) };
  const rows = [];
  for (let k = 0; k < all.length;) {
    if (shown.has(k)) { rows.push({ k: k++ }); continue; }
    let end = k;
    while (end < all.length && !shown.has(end)) end++;
    if (all.slice(k, end).some((t) => t.trim())) rows.push({ fold: [k, end] });
    else if (k > 0 && end < all.length) for (let n = k; n < end; n++) rows.push({ k: n });
    k = end;
  }
  return { lines: all, rows };
}

// The panel is rebuilt only when its tab or its open folds change. Otherwise a step moves the
// highlight on the lines already there, which CSS fades, and the panel scrolls to it smoothly.
let codeKey = '';
function drawCode(s, keep) {
  drawn = s;
  if (s.code?.f && !keep) tab = s.code.f;
  $('tabs').innerHTML = Object.entries(FILES).map(([k, f]) => `<button class="${k === tab ? 'on' : ''}" data-f="${k}">${esc(f.tab)}</button>`).join('');
  $('tabs').querySelectorAll('button').forEach((b) => { b.onclick = () => { tab = b.dataset.f; drawCode({}); }; });
  const { lines, rows } = view(tab), on = s.code?.f === tab ? lit(lines, s.code.m) : new Set();
  // A step opens any fold that hides a line it lights; a fold the reader toggles stays as they left it.
  if (!keep) for (const r of rows) if (r.fold) for (let n = r.fold[0]; n < r.fold[1]; n++) if (on.has(n)) { open.add(`${tab}:${r.fold[0]}`); break; }
  const box = $('code'), top = box.scrollTop, key = `${tab}|${[...open].filter((id) => id.startsWith(`${tab}:`)).sort()}`;
  const rebuilt = key !== codeKey;
  if (rebuilt) {
    codeKey = key;
    const line = (n, x) => `<span class="ln${x ? ' x' : ''}${on.has(n) ? ' hl' : ''}" data-n="${n}">${esc(lines[n]) || ' '}</span>`;
    box.innerHTML = rows.map((r) => {
      if (!r.fold) return line(r.k);
      const [a, b] = r.fold, id = `${tab}:${a}`, n = `${b - a} line${b - a === 1 ? '' : 's'}`;
      if (!open.has(id)) return `<button type="button" class="fold" data-id="${id}" aria-expanded="false">… ${n} hidden · show</button>`;
      let out = `<button type="button" class="fold" data-id="${id}" aria-expanded="true">▴ hide ${n}</button>`;
      for (let k = a; k < b; k++) out += line(k, true);
      return out;
    }).join('');
    box.querySelectorAll('.fold').forEach((b) => {
      b.onclick = () => { const id = b.dataset.id; if (!open.delete(id)) open.add(id); drawCode(drawn, true); box.querySelector(`[data-id="${id}"]`)?.focus({ preventScroll: true }); };
    });
  } else {
    for (const el of box.querySelectorAll('.ln')) el.classList.toggle('hl', on.has(+el.dataset.n));
  }
  if (keep) { box.scrollTop = top; return; }
  // Scroll the code panel alone; scrollIntoView would also move the page off the dataflow.
  const hl = box.querySelector('.hl');
  if (hl) box.scrollTo({ top: box.scrollTop + hl.getBoundingClientRect().top - box.getBoundingClientRect().top - box.clientHeight / 3, behavior: rebuilt || still.matches ? 'instant' : 'smooth' });
}

let first = true;
function go(k) {
  i = Math.max(0, Math.min(STEPS.length - 1, k));
  const s = STEPS[i];
  $('count').textContent = `Step ${i + 1} of ${STEPS.length}`;
  $('st').textContent = s.t; $('sb').innerHTML = s.b; $('st').parentElement.scrollTop = 0;
  const kind = s.claim?.kind ?? 'illustrative';
  $('badges').innerHTML = `<span class="badge ${kind}" title="${esc(s.claim?.ref ?? '')}">${esc(kind)}${s.claim?.ref ? ` · ${esc(s.claim.ref)}` : ''}</span>`
    + (s.side ? `<span class="badge side">${s.side === 'a' ? 'before' : 'after'}</span>` : '');
  if (!first) enter([$('st'), $('sb'), $('badges')], { opacity: 0, transform: 'translateY(4px)' });
  first = false;
  if (PANELS.includes('flow')) drawFlow(s);
  if (PANELS.includes('ui')) drawUi();
  if (PANELS.includes('code')) drawCode(s);
  if (PANELS.includes('wire')) $('wire').textContent = s.wire ?? '(nothing crosses the wire at this step)';
  if (PANELS.includes('evidence')) $('ev').innerHTML = (s.evidence ?? []).map((e) => `<dt>${esc(e.label)}</dt><dd title="${esc(e.source)}">${esc(e.value)}</dd>`).join('') || '<dt>—</dt><dd>no measurement for this step</dd>';
  [...$('bar').children].forEach((b, k) => { b.className = k < i ? 'done' : k === i ? 'cur' : ''; });
  // The step lives in the URL, so a link followed from here comes back to it.
  if (location.hash !== `#s=${i + 1}`) history.replaceState(history.state, '', `#s=${i + 1}`);
}

function play() {
  if (timer) { clearInterval(timer); timer = null; $('play').textContent = 'Play'; return; }
  $('play').textContent = 'Pause';
  timer = setInterval(() => { if (i >= STEPS.length - 1) play(); else go(i + 1); }, 3200);
}
$('prev').onclick = () => go(i - 1); $('next').onclick = () => go(i + 1); $('play').onclick = play;
addEventListener('keydown', (e) => { if (e.key === 'ArrowRight') go(i + 1); if (e.key === 'ArrowLeft') go(i - 1); if (e.key === ' ' && !e.target.closest?.('.fold')) { e.preventDefault(); play(); } if (e.key === 'Escape' && !$('back').hidden) $('back').click(); });
const fromHash = () => +(/^#s=(\d+)$/.exec(location.hash)?.[1] ?? 1) - 1;
addEventListener('hashchange', () => go(fromHash()));
go(fromHash());
})();
</script>
</body>
</html>
```
