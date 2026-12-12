// The one page `bundle serve` returns. Self-contained: no CDN, no font, no framework, so it
// works offline and from a plugin install with nothing built. Everything it shows comes from
// the server's read-only JSON routes.
//
// Written under `String.raw` so the client's regexes keep their backslashes. The client code
// therefore uses no backticks and no template interpolation of its own; the one interpolation
// below splices in `keyAction`, which lives out here so the tests can call it.

/**
 * What a keypress does, decided from the key and the page's state alone. Returns an action
 * name, or null to leave the key to the browser. A key typed into a field is never a shortcut,
 * except Escape, which leaves the field.
 * @param {string} key `KeyboardEvent.key`
 * @param {{modifier?: boolean, typing?: boolean, onControl?: boolean, overlay?: boolean,
 *   navOpen?: boolean, pendingG?: boolean, view?: string, rows?: boolean}} state
 * @returns {string | null}
 */
export function keyAction(key, state) {
  if (state.modifier) return null;
  if (state.overlay) return key === 'Escape' || key === '?' ? 'close' : null;
  if (state.typing) return key === 'Escape' ? 'blur' : null;
  /** @type {Record<string, string>} */
  const tabs = { e: 'entries', g: 'gaps', c: 'cleanup', h: 'history' };
  /** @type {Record<string, string>} */
  const numbers = { 1: 'entries', 2: 'gaps', 3: 'cleanup', 4: 'history' };
  if (state.pendingG) return tabs[key] ? 'tab:' + tabs[key] : null;
  if (numbers[key]) return 'tab:' + numbers[key];
  if (key === '/') return 'search';
  if (key === '?') return 'help';
  if (key === 'g') return 'g';
  if (key === 'j' || key === 'ArrowDown') return state.rows ? 'next' : null;
  if (key === 'k' || key === 'ArrowUp') return state.rows ? 'prev' : null;
  if (key === 'Enter') return state.rows && !state.onControl ? 'open' : null;
  if (key === 'Escape') {
    if (state.navOpen) return 'nav';
    return state.view && state.view !== 'entries' ? 'back' : null;
  }
  if (key === 'Backspace' || key === 'u') {
    if (state.onControl && key === 'Backspace') return null;
    return state.view && state.view !== 'entries' ? 'back' : null;
  }
  return null;
}

export const PAGE = String.raw`<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>bundle</title>
<style>
:root {
  --bg: #f7f7f5; --panel: #ffffff; --ink: #1d1d1b; --muted: #6b6b66; --line: #e4e3de;
  --accent: #4f46e5; --accent-soft: #eef0ff; --warn: #b45309; --warn-soft: #fff4e5;
  --ok: #047857; --ok-soft: #e7f6ef; --code: #f2f1ed;
  --mono: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
}
@media (prefers-color-scheme: dark) {
  :root {
    --bg: #161615; --panel: #1e1e1c; --ink: #ecebe7; --muted: #9b9a94; --line: #2f2e2b;
    --accent: #a5b4fc; --accent-soft: #272a45; --warn: #fbbf24; --warn-soft: #3a2d12;
    --ok: #6ee7b7; --ok-soft: #12302a; --code: #262624;
  }
}
* { box-sizing: border-box; }
html, body { margin: 0; height: 100%; }
body { min-width: 375px; display: flex; flex-direction: column; font: 14px/1.5 -apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif; color: var(--ink); background: var(--bg); }
a { color: var(--accent); text-decoration: none; }
a:hover { text-decoration: underline; }
:focus-visible { outline: 2px solid var(--accent); outline-offset: 2px; border-radius: 4px; }
main:focus { outline: none; }
header { min-height: 52px; flex: none; display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; padding: 8px 18px; border-bottom: 1px solid var(--line); background: var(--panel); position: sticky; top: 0; z-index: 2; }
.brand { font-weight: 700; letter-spacing: -0.01em; display: flex; align-items: center; gap: 8px; }
.brand i { width: 18px; height: 18px; border-radius: 5px; background: var(--accent); display: inline-block; }
select, input, button { font: inherit; color: inherit; background: var(--bg); border: 1px solid var(--line); border-radius: 7px; padding: 5px 9px; }
button { cursor: pointer; }
header #vault { flex: 0 1 auto; min-width: 0; max-width: 280px; text-overflow: ellipsis; }
header .search { margin-left: auto; flex: 1 1 200px; min-width: 0; max-width: 380px; }
.menu { display: none; padding: 5px 10px; }
.keys-btn { flex: none; width: 32px; padding: 5px 0; color: var(--muted); }
.layout { flex: 1; min-height: 0; display: grid; grid-template-columns: 240px minmax(0, 1fr); }
aside { border-right: 1px solid var(--line); padding: 14px 12px; overflow: auto; background: var(--panel); }
aside h4 { margin: 18px 6px 6px; font-size: 11px; text-transform: uppercase; letter-spacing: 0.06em; color: var(--muted); }
.nav a { display: flex; justify-content: space-between; padding: 6px 8px; border-radius: 7px; color: var(--ink); }
.nav a:hover { background: var(--bg); text-decoration: none; }
.nav a.on { background: var(--accent-soft); color: var(--accent); font-weight: 600; }
.nav a:focus-visible { outline-offset: -2px; }
.nav .n { color: var(--muted); font-variant-numeric: tabular-nums; }
.filters label { display: block; margin: 8px 6px 2px; font-size: 12px; color: var(--muted); }
.filters select, .filters input { width: 100%; }
.where { margin: 18px 6px 0; font-size: 12px; color: var(--muted); word-break: break-all; }
main { overflow: auto; min-width: 0; padding: 22px 28px 60px; container-type: inline-size; }
h1 { font-size: 20px; margin: 0 0 4px; letter-spacing: -0.01em; overflow-wrap: anywhere; }
.sub { color: var(--muted); margin: 0 0 18px; overflow-wrap: anywhere; }
.group { margin: 22px 0 8px; font-size: 12px; text-transform: uppercase; letter-spacing: 0.06em; color: var(--muted); }
.tw { overflow-x: auto; border: 1px solid var(--line); border-radius: 10px; background: var(--panel); }
.tw > table { border: 0; border-radius: 0; }
table { width: 100%; border-collapse: collapse; background: var(--panel); border: 1px solid var(--line); border-radius: 10px; overflow: hidden; }
th, td { text-align: left; padding: 9px 12px; border-bottom: 1px solid var(--line); vertical-align: top; }
th { font-size: 12px; color: var(--muted); font-weight: 600; background: var(--bg); }
tr:last-child td { border-bottom: 0; }
tr.row { cursor: pointer; }
tr.row:hover td { background: var(--bg); }
tr.row.sel td { background: var(--accent-soft); }
tr.row.sel td:first-child { box-shadow: inset 3px 0 0 var(--accent); }
.path { color: var(--muted); font: 12px var(--mono); overflow-wrap: anywhere; }
.chips { display: flex; flex-wrap: wrap; gap: 4px; }
.chip { display: inline-block; white-space: nowrap; padding: 1px 8px; margin: 0 4px 2px 0; border-radius: 999px; font-size: 12px; background: var(--bg); border: 1px solid var(--line); }
.chips .chip { margin: 0; }
.chip.active { background: var(--ok-soft); color: var(--ok); border-color: transparent; }
.chip.stale { background: var(--warn-soft); color: var(--warn); border-color: transparent; }
.chip.canonical { background: var(--accent-soft); color: var(--accent); border-color: transparent; }
.empty { padding: 28px; text-align: center; color: var(--muted); background: var(--panel); border: 1px dashed var(--line); border-radius: 10px; }
.note { padding: 10px 14px; border-radius: 8px; background: var(--accent-soft); margin: 0 0 16px; }
.note.warn { background: var(--warn-soft); }
code, pre { font-family: var(--mono); font-size: 12.5px; }
code { background: var(--code); padding: 1px 5px; border-radius: 4px; overflow-wrap: anywhere; }
pre { background: var(--code); padding: 12px 14px; border-radius: 8px; overflow: auto; max-width: 100%; }
pre code { background: none; padding: 0; overflow-wrap: normal; }
.file { display: grid; grid-template-columns: minmax(0, 1fr) minmax(200px, 260px); gap: 24px; align-items: start; margin-top: 14px; }
.side { min-width: 0; }
.doc { min-width: 0; background: var(--panel); border: 1px solid var(--line); border-radius: 10px; padding: 22px 28px; min-height: 200px; overflow-wrap: break-word; }
.doc.markdown > div { max-width: 80ch; }
.doc.markdown table { display: block; width: max-content; max-width: 100%; overflow-x: auto; }
.doc.frame { padding: 0; overflow: hidden; }
.doc iframe { width: 100%; height: calc(100vh - 200px); border: 0; background: #fff; }
.doc img { max-width: 100%; }
.doc h1, .doc h2, .doc h3 { letter-spacing: -0.01em; }
.doc table { margin: 12px 0; }
.doc blockquote { margin: 10px 0; padding: 2px 14px; border-left: 3px solid var(--line); color: var(--muted); }
.side h4 { margin: 0 0 8px; font-size: 12px; text-transform: uppercase; letter-spacing: 0.06em; color: var(--muted); }
.commit { padding: 8px 0; border-bottom: 1px solid var(--line); font-size: 13px; overflow-wrap: anywhere; }
.commit .sha { font: 12px var(--mono); color: var(--accent); }
.commit .meta { color: var(--muted); font-size: 12px; }
.bar { height: 6px; border-radius: 3px; background: var(--accent); opacity: 0.6; }
.back { display: inline-block; margin-bottom: 12px; }
mark { background: #fde68a; color: #1d1d1b; border-radius: 2px; }
.wikilink { color: var(--accent); border-bottom: 1px dashed var(--accent); }
.hint { font: 12px var(--mono); color: var(--muted); margin-top: 12px; overflow-wrap: anywhere; }
dialog { border: 1px solid var(--line); border-radius: 12px; background: var(--panel); color: var(--ink); padding: 18px 22px; width: min(440px, calc(100vw - 32px)); }
dialog::backdrop { background: rgb(0 0 0 / 0.45); }
dialog h2 { margin: 0 0 10px; font-size: 16px; }
dialog table { border: 0; background: none; }
dialog td { border: 0; padding: 4px 10px 4px 0; }
dialog .close { margin-top: 12px; }
kbd { font: 12px var(--mono); padding: 1px 6px; border: 1px solid var(--line); border-bottom-width: 2px; border-radius: 5px; background: var(--bg); white-space: nowrap; }
@container (max-width: 780px) {
  .file { grid-template-columns: minmax(0, 1fr); }
  .side { order: 2; }
}
@container (max-width: 560px) {
  .col-tags { display: none; }
  .doc { padding: 16px; }
  th, td { padding: 8px 10px; }
}
@media (max-width: 760px) {
  html, body { height: auto; }
  html { scroll-padding-top: 108px; }
  header { padding: 8px 12px; }
  .menu { display: inline-block; }
  header .search { order: 5; flex-basis: 100%; max-width: none; margin-left: 0; }
  header #vault { flex: 1 1 0; max-width: none; }
  .layout { display: block; }
  aside { display: none; border-right: 0; border-bottom: 1px solid var(--line); }
  body.nav-open aside { display: block; }
  main { overflow: visible; padding: 16px 14px 48px; }
}
</style>
</head>
<body>
<header>
  <button id="menu" class="menu" type="button" aria-controls="side" aria-expanded="false" aria-label="Show navigation">☰</button>
  <div class="brand"><i></i>bundle</div>
  <select id="vault" aria-label="Vault"></select>
  <input id="q" class="search" type="search" placeholder="Search this vault  /" aria-label="Search this vault" aria-keyshortcuts="/">
  <button id="keys" class="keys-btn" type="button" aria-label="Keyboard shortcuts" aria-keyshortcuts="?" title="Keyboard shortcuts (?)">?</button>
</header>
<dialog id="help" aria-labelledby="help-title">
  <h2 id="help-title">Keyboard shortcuts</h2>
  <table><tbody>
    <tr><td><kbd>/</kbd></td><td>Search this vault</td></tr>
    <tr><td><kbd>j</kbd> <kbd>↓</kbd> · <kbd>k</kbd> <kbd>↑</kbd></td><td>Next · previous row</td></tr>
    <tr><td><kbd>Enter</kbd></td><td>Open the selected row</td></tr>
    <tr><td><kbd>Esc</kbd> <kbd>u</kbd> <kbd>⌫</kbd></td><td>Back to the list</td></tr>
    <tr><td><kbd>1</kbd>–<kbd>4</kbd></td><td>Entries · Gaps · Cleanup · History</td></tr>
    <tr><td><kbd>g</kbd> then <kbd>e</kbd> <kbd>g</kbd> <kbd>c</kbd> <kbd>h</kbd></td><td>The same four tabs</td></tr>
    <tr><td><kbd>?</kbd></td><td>Show or hide this list</td></tr>
  </tbody></table>
  <form method="dialog"><button class="close">Close</button></form>
</dialog>
<div class="layout">
  <aside id="side" aria-label="Vault navigation">
    <div class="nav" id="nav"></div>
    <h4>Kinds</h4>
    <div class="nav" id="kinds"></div>
    <h4>Filters</h4>
    <div class="filters">
      <label for="status">Status</label><select id="status"></select>
      <label for="tag">Tag</label><select id="tag"></select>
      <label for="stale">Not updated for (days)</label><input id="stale" type="number" min="0" placeholder="any">
      <label for="filter">Title or path</label><input id="filter" type="text" placeholder="filter">
    </div>
    <div class="where" id="where"></div>
  </aside>
  <main id="main" tabindex="-1"><div class="empty">Loading…</div></main>
</div>
<script>
(function () {
  'use strict';
  var S = { vaults: [], id: null, snap: null, sel: -1, lastPath: null, pendingG: false, gTimer: 0 };
  var main = document.getElementById('main');

  function h(tag, attrs, kids) {
    var e = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      var v = attrs[k];
      if (v === null || v === undefined || v === false) return;
      if (k === 'class') e.className = v;
      else if (k === 'text') e.textContent = v;
      else if (k === 'html') e.innerHTML = v;
      else if (k.slice(0, 2) === 'on') e.addEventListener(k.slice(2), v);
      else e.setAttribute(k, v === true ? '' : v);
    });
    (kids || []).forEach(function (c) {
      if (c === null || c === undefined) return;
      e.appendChild(c.nodeType ? c : document.createTextNode(String(c)));
    });
    return e;
  }
  function api(path) {
    return fetch(path).then(function (r) {
      return r.json().then(function (body) {
        if (!r.ok) throw new Error(body.error || r.statusText);
        return body;
      });
    });
  }
  function esc(s) {
    return String(s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function size(n) {
    if (n < 1024) return n + ' B';
    if (n < 1048576) return (n / 1024).toFixed(1) + ' KB';
    if (n < 1073741824) return (n / 1048576).toFixed(1) + ' MB';
    return (n / 1073741824).toFixed(2) + ' GB';
  }
  function day(iso) { return iso ? String(iso).slice(0, 10) : ''; }
  function q(name) { return encodeURIComponent(name); }
  function rawUrl(path) { return '/raw?id=' + q(S.id) + '&path=' + q(path); }
  function fileHash(path) { return '#/' + S.id + '/file/' + q(path); }

  // ---- routing -----------------------------------------------------------------------------
  function parse() {
    var raw = location.hash.replace(/^#\/?/, '');
    var query = '';
    var at = raw.indexOf('?');
    if (at >= 0) { query = raw.slice(at + 1); raw = raw.slice(0, at); }
    var parts = raw.split('/');
    return {
      id: parts[0] || '',
      tab: parts[1] || 'entries',
      rest: decodeURIComponent(parts.slice(2).join('/')),
      query: new URLSearchParams(query)
    };
  }
  function route() {
    var r = parse();
    if (!r.id || !S.vaults.some(function (v) { return v.id === r.id; })) {
      var first = S.vaults.filter(function (v) { return v.bundle; })[0] || S.vaults[0];
      if (!first) { main.replaceChildren(h('div', { class: 'empty', text: 'No vaults registered.' })); return; }
      location.replace('#/' + first.id + '/entries');
      return;
    }
    var load = r.id === S.id && S.snap ? Promise.resolve() : loadVault(r.id);
    load.then(function () { render(r); }).catch(fail);
  }
  function loadVault(id) {
    S.id = id;
    S.snap = null;
    document.getElementById('vault').value = id;
    var v = S.vaults.filter(function (x) { return x.id === id; })[0];
    if (!v.bundle) return Promise.reject(new Error(v.path + ' is not a bundle yet. Run: my-command-tools bundle init ' + v.path));
    return api('/api/vault?id=' + q(id)).then(function (snap) { S.snap = snap; fillFilters(); });
  }
  function fail(err) {
    main.replaceChildren(h('div', { class: 'note warn', text: err.message }));
  }

  // ---- sidebar -----------------------------------------------------------------------------
  function fillFilters() {
    var e = S.snap.entries;
    var statuses = uniq(e.map(function (x) { return x.status; }));
    var tags = uniq([].concat.apply([], e.map(function (x) { return x.tags; })));
    setOptions('status', ['any status'].concat(statuses));
    setOptions('tag', ['any tag'].concat(tags));
    document.getElementById('stale').value = '';
    document.getElementById('filter').value = '';
    document.getElementById('where').replaceChildren(
      h('div', { text: S.snap.vault }),
      h('div', { text: S.snap.git ? 'Nested repo: yes, no remote' : 'Nested repo: none' })
    );
  }
  function uniq(list) {
    return list.filter(function (x, i) { return x && list.indexOf(x) === i; }).sort();
  }
  function setOptions(id, values) {
    var el = document.getElementById(id);
    el.replaceChildren.apply(el, values.map(function (v, i) { return h('option', { value: i ? v : '', text: v }); }));
  }
  function sidebar(r) {
    var s = S.snap;
    var kind = r.query.get('kind') || '';
    function link(tab, label, n) {
      var on = r.tab === tab || (tab === 'entries' && r.tab === 'file');
      return h('a', { href: '#/' + S.id + '/' + tab, class: on ? 'on' : '' }, [label, h('span', { class: 'n', text: n === null ? '' : n })]);
    }
    document.getElementById('nav').replaceChildren(
      link('entries', 'Entries', s.entries.length),
      link('gaps', 'Gaps', s.gaps.length),
      link('cleanup', 'Cleanup', s.gc.ignored.count + s.gc.oversized.length),
      link('history', 'History', s.commits.length)
    );
    var counts = {};
    s.entries.forEach(function (x) { var k = x.kind || 'other'; counts[k] = (counts[k] || 0) + 1; });
    var kinds = [h('a', { href: '#/' + S.id + '/entries', class: r.tab === 'entries' && !kind ? 'on' : '' }, ['All kinds', h('span', { class: 'n', text: s.entries.length })])];
    s.kinds.concat(counts.other ? ['other'] : []).forEach(function (k) {
      kinds.push(h('a', { href: '#/' + S.id + '/entries?kind=' + q(k), class: kind === k ? 'on' : '' }, [k, h('span', { class: 'n', text: counts[k] || 0 })]));
    });
    document.getElementById('kinds').replaceChildren.apply(document.getElementById('kinds'), kinds);
  }

  // ---- views -------------------------------------------------------------------------------
  function render(r) {
    sidebar(r);
    if (r.tab === 'file') return showFile(r.rest);
    if (r.tab === 'gaps') return showGaps();
    if (r.tab === 'cleanup') return showCleanup();
    if (r.tab === 'history') return showHistory();
    if (r.tab === 'search') return showSearch(r.rest);
    return showEntries(r.query.get('kind') || '');
  }

  function filtered(kind) {
    var status = document.getElementById('status').value;
    var tag = document.getElementById('tag').value;
    var stale = document.getElementById('stale').value;
    var text = document.getElementById('filter').value.toLowerCase();
    return S.snap.entries.filter(function (x) {
      if (kind && (x.kind || 'other') !== kind) return false;
      if (status && x.status !== status) return false;
      if (tag && x.tags.indexOf(tag) < 0) return false;
      if (stale !== '' && (x.days === null || x.days < Number(stale))) return false;
      if (text && (String(x.title || '') + ' ' + x.path).toLowerCase().indexOf(text) < 0) return false;
      return true;
    });
  }

  function showEntries(kind) {
    var list = filtered(kind);
    var out = [
      h('h1', { text: kind ? kind : S.snap.name }),
      h('p', { class: 'sub', text: list.length + ' of ' + S.snap.entries.length + ' entries · ' + S.snap.vault })
    ];
    if (!list.length) {
      out.push(h('div', { class: 'empty', text: 'Nothing matches. New entries: my-command-tools bundle new ' + S.snap.vault + ' <kind> "<title>"' }));
    }
    var groups = {};
    list.forEach(function (x) { var k = x.kind || 'other'; (groups[k] = groups[k] || []).push(x); });
    S.snap.kinds.concat(['other']).forEach(function (k) {
      var rows = groups[k];
      if (!rows) return;
      rows.sort(function (a, b) { return String(b.updated).localeCompare(String(a.updated)); });
      out.push(h('div', { class: 'group', text: k + ' · ' + rows.length }));
      out.push(h('div', { class: 'tw' }, [h('table', {}, [
        h('thead', {}, [h('tr', {}, [['Title', ''], ['Tags', 'col-tags'], ['Status', ''], ['Updated', '']].map(function (t) { return h('th', { text: t[0], class: t[1] || null }); }))]),
        h('tbody', {}, rows.map(function (x) {
          return h('tr', { class: 'row', 'data-path': x.path, onclick: function () { location.hash = fileHash(x.path); } }, [
            h('td', {}, [h('a', { href: fileHash(x.path), text: x.title || x.path.split('/').pop() }), h('div', { class: 'path', text: x.path })]),
            h('td', { class: 'col-tags' }, x.tags.map(function (t) { return h('span', { class: 'chip', text: '#' + t }); })),
            h('td', {}, [x.status ? h('span', { class: 'chip ' + x.status, text: x.status }) : null, x.canonical ? h('span', { class: 'chip canonical', text: 'canonical' }) : null]),
            h('td', { style: 'white-space:nowrap' }, [day(x.updated), h('div', { class: 'path', text: x.days === null ? '' : x.days + 'd ago' })])
          ]);
        }))
      ])]));
    });
    main.replaceChildren.apply(main, out);
    restoreSelection();
  }

  // ---- keyboard selection over the rows a list view renders --------------------------------
  function rowEls() { return Array.prototype.slice.call(main.querySelectorAll('tr.row')); }
  function select(i) {
    var rows = rowEls();
    if (!rows.length) return;
    S.sel = Math.max(0, Math.min(rows.length - 1, i));
    rows.forEach(function (r, n) {
      r.classList.toggle('sel', n === S.sel);
      if (n === S.sel) r.setAttribute('aria-current', 'true'); else r.removeAttribute('aria-current');
    });
    rows[S.sel].scrollIntoView({ block: 'nearest' });
  }
  function restoreSelection() {
    S.sel = -1;
    var rows = rowEls();
    for (var i = 0; i < rows.length; i++) {
      if (rows[i].getAttribute('data-path') === S.lastPath) { select(i); return; }
    }
  }

  function showFile(path) {
    main.replaceChildren(h('div', { class: 'empty', text: 'Loading ' + path + '…' }));
    api('/api/file?id=' + q(S.id) + '&path=' + q(path)).then(function (f) {
      var entry = S.snap.entries.filter(function (x) { return x.path === path; })[0] || {};
      var fm = f.frontmatter || {};
      var tags = entry.tags || [];
      var chips = [
        entry.kind ? h('span', { class: 'chip', text: entry.kind }) : null,
        entry.status ? h('span', { class: 'chip ' + entry.status, text: entry.status }) : null,
        entry.canonical ? h('span', { class: 'chip canonical', text: 'canonical' }) : null
      ].concat(tags.map(function (t) { return h('span', { class: 'chip', text: '#' + t }); }));
      var meta = [];
      if (fm.created) meta.push('created ' + fm.created);
      if (entry.updated) meta.push('updated ' + entry.updated);
      meta.push(size(f.bytes));
      var source = fm.source ? h('div', { class: 'path' }, ['source: ', /^https?:\/\//.test(fm.source) ? h('a', { href: fm.source, target: '_blank', rel: 'noopener', text: fm.source }) : fm.source]) : null;
      var doc = body(f, path);
      S.lastPath = path;
      // Wrapped in h(), which drops a null child: replaceChildren would print it as "null".
      main.replaceChildren(h('div', {}, [
        h('a', { class: 'back', href: '#/' + S.id + '/entries' + (entry.kind ? '?kind=' + q(entry.kind) : ''), text: '← Entries' }),
        h('h1', { text: entry.title || path.split('/').pop() }),
        h('p', { class: 'sub' }, [h('span', { class: 'path', text: path }), ' · ', meta.join(' · '), ' · ', h('a', { href: rawUrl(path), target: '_blank', rel: 'noopener', text: 'open raw' })]),
        h('div', { class: 'chips' }, chips),
        source,
        h('div', { class: 'file' }, [doc, provenance(f.history)])
      ]));
      main.scrollTop = 0;
      window.scrollTo(0, 0);
      // Focus lands on the page body, so arrows and Space scroll the entry without a click.
      if (!isField(document.activeElement)) main.focus({ preventScroll: true });
    }).catch(fail);
  }

  function provenance(commits) {
    var kids = [h('h4', { text: 'Provenance' })];
    if (!commits.length) {
      kids.push(h('div', { class: 'empty', text: 'No commit in the vault repo touches this file. It was written outside the CLI, or edited and not committed.' }));
    }
    commits.forEach(function (c) {
      kids.push(h('div', { class: 'commit' }, [
        h('span', { class: 'sha', text: c.sha }), ' ', c.subject,
        h('div', { class: 'meta', text: c.author + ' · ' + c.date.replace('T', ' ').slice(0, 16) })
      ]));
    });
    return h('div', { class: 'side' }, kids);
  }

  function body(f, path) {
    if (f.view === 'html') {
      return h('div', { class: 'doc frame' }, [h('iframe', { src: rawUrl(path), sandbox: 'allow-scripts', title: path })]);
    }
    if (f.view === 'image') return h('div', { class: 'doc' }, [h('img', { src: rawUrl(path), alt: path })]);
    if (f.view === 'binary') return h('div', { class: 'doc empty', text: 'Binary file, ' + size(f.bytes) + '. Use “open raw” to download it.' });
    var note = f.truncated ? h('div', { class: 'note warn', text: 'Showing the first 2 MB.' }) : null;
    if (f.view === 'markdown') {
      var text = f.text.replace(/^---\r?\n[\s\S]*?\r?\n---[ \t]*\r?\n?/, '');
      return h('div', { class: 'doc markdown' }, [note, h('div', { html: markdown(text, path) })]);
    }
    if (f.view === 'csv') return h('div', { class: 'doc' }, [note, csvTable(f.text, /\.tsv$/i.test(path) ? '\t' : ',')]);
    if (f.view === 'json') {
      var pretty = f.text;
      try { pretty = JSON.stringify(JSON.parse(f.text), null, 2); } catch (e) { /* shown as written */ }
      return h('div', { class: 'doc' }, [note, h('pre', { class: 'json' }, [h('code', { text: pretty })])]);
    }
    return h('div', { class: 'doc' }, [note, h('pre', {}, [h('code', { text: f.text })])]);
  }

  function csvTable(text, sep) {
    var rows = [], row = [], field = '', quoted = false;
    for (var i = 0; i < text.length; i++) {
      var c = text[i];
      if (quoted) {
        if (c === '"') { if (text[i + 1] === '"') { field += '"'; i++; } else quoted = false; } else field += c;
      } else if (c === '"') quoted = true;
      else if (c === sep) { row.push(field); field = ''; }
      else if (c === '\n') { row.push(field); rows.push(row); row = []; field = ''; }
      else if (c !== '\r') field += c;
    }
    if (field !== '' || row.length) { row.push(field); rows.push(row); }
    if (!rows.length) return h('div', { class: 'empty', text: 'Empty file.' });
    var head = rows[0];
    return h('table', {}, [
      h('thead', {}, [h('tr', {}, head.map(function (c) { return h('th', { text: c }); }))]),
      h('tbody', {}, rows.slice(1, 2001).map(function (r) { return h('tr', {}, r.map(function (c) { return h('td', { text: c }); })); }))
    ]);
  }

  // ---- Markdown: escape first, then mark up, so no HTML in a note ever reaches the page ----
  function resolveIn(from, href) {
    var parts = from.split('/').slice(0, -1);
    href.split('/').forEach(function (p) {
      if (p === '..') parts.pop();
      else if (p && p !== '.') parts.push(p);
    });
    return parts.join('/');
  }
  function target(href, from, image) {
    var raw = href.replace(/&amp;/g, '&');
    if (/^(https?:|mailto:)/i.test(raw)) return href;
    if (/^[a-z][a-z0-9+.-]*:/i.test(raw) || raw.charAt(0) === '/') return '#';
    if (raw.charAt(0) === '#') return href;
    var path = decodeURIComponent(raw.split('#')[0]);
    var resolved = resolveIn(from, path);
    if (!image && /\.md$/i.test(resolved)) return esc(fileHash(resolved));
    return esc(rawUrl(resolved));
  }
  function inline(s, from) {
    var codes = [];
    s = s.replace(/\x60([^\x60]+)\x60/g, function (_, c) { codes.push(c); return '\u0000' + (codes.length - 1) + '\u0000'; });
    s = esc(s);
    s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+&quot;[^&]*&quot;)?\)/g, function (_, alt, href) {
      return '<img alt="' + alt + '" src="' + target(href, from, true) + '">';
    });
    s = s.replace(/\[([^\]]+)\]\(([^)\s]+)(?:\s+&quot;[^&]*&quot;)?\)/g, function (_, text, href) {
      var t = target(href, from, false);
      var external = /^(https?:|mailto:)/i.test(t);
      return '<a href="' + t + '"' + (external ? ' target="_blank" rel="noopener"' : '') + '>' + text + '</a>';
    });
    s = s.replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, function (_, name, label) { return '<span class="wikilink">' + (label || name) + '</span>'; });
    s = s.replace(/(^|[\s(])(https?:\/\/[^\s<)]+)/g, '$1<a href="$2" target="_blank" rel="noopener">$2</a>');
    s = s.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/__([^_]+)__/g, '<strong>$1</strong>');
    s = s.replace(/(^|[^*\w])\*([^*\s][^*]*?)\*(?!\*)/g, '$1<em>$2</em>').replace(/(^|[^_\w])_([^_\s][^_]*?)_(?!\w)/g, '$1<em>$2</em>');
    s = s.replace(/~~([^~]+)~~/g, '<del>$1</del>');
    return s.replace(/\u0000(\d+)\u0000/g, function (_, i) { return '<code>' + esc(codes[Number(i)]) + '</code>'; });
  }
  function cells(line) {
    return line.trim().replace(/^\|/, '').replace(/\|$/, '').split(/(?<!\\)\|/).map(function (c) { return c.trim().replace(/\\\|/g, '|'); });
  }
  var DIVIDER = /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)*\|?\s*$/;
  var LIST = /^(\s*)([-*+]|\d+[.)])\s+(.*)$/;
  function isBlockStart(line, next) {
    return /^(\x60\x60\x60|~~~)/.test(line) || /^#{1,6}\s/.test(line) || /^>/.test(line) || LIST.test(line) ||
      /^\s*([-*_])(\s*\1){2,}\s*$/.test(line) || (line.indexOf('|') >= 0 && DIVIDER.test(next || ''));
  }
  function markdown(src, from) {
    var lines = src.replace(/\r\n?/g, '\n').split('\n');
    var out = [];
    var i = 0;
    while (i < lines.length) {
      var line = lines[i];
      var fence = line.match(/^(\x60\x60\x60|~~~)\s*([\w-]*)/);
      if (fence) {
        var code = [];
        i++;
        while (i < lines.length && lines[i].indexOf(fence[1]) !== 0) code.push(lines[i++]);
        i++;
        out.push('<pre><code>' + esc(code.join('\n')) + '</code></pre>');
        continue;
      }
      var heading = line.match(/^(#{1,6})\s+(.*?)\s*#*\s*$/);
      if (heading) { out.push('<h' + heading[1].length + '>' + inline(heading[2], from) + '</h' + heading[1].length + '>'); i++; continue; }
      if (/^\s*([-*_])(\s*\1){2,}\s*$/.test(line)) { out.push('<hr>'); i++; continue; }
      if (/^>/.test(line)) {
        var quote = [];
        while (i < lines.length && /^>/.test(lines[i])) quote.push(lines[i++].replace(/^>\s?/, ''));
        out.push('<blockquote>' + markdown(quote.join('\n'), from) + '</blockquote>');
        continue;
      }
      if (line.indexOf('|') >= 0 && DIVIDER.test(lines[i + 1] || '')) {
        var head = cells(line);
        i += 2;
        var body = [];
        while (i < lines.length && lines[i].indexOf('|') >= 0 && lines[i].trim()) body.push(cells(lines[i++]));
        out.push('<table><thead><tr>' + head.map(function (c) { return '<th>' + inline(c, from) + '</th>'; }).join('') + '</tr></thead><tbody>' +
          body.map(function (r) { return '<tr>' + r.map(function (c) { return '<td>' + inline(c, from) + '</td>'; }).join('') + '</tr>'; }).join('') + '</tbody></table>');
        continue;
      }
      if (LIST.test(line)) {
        var items = [];
        while (i < lines.length && (LIST.test(lines[i]) || (/^\s{2,}\S/.test(lines[i]) && items.length))) {
          var m = lines[i].match(LIST);
          if (m) items.push({ indent: m[1].length, ordered: /\d/.test(m[2]), text: m[3] });
          else items[items.length - 1].text += ' ' + lines[i].trim();
          i++;
        }
        out.push(list(items, 0, from).html);
        continue;
      }
      if (!line.trim()) { i++; continue; }
      var para = [];
      while (i < lines.length && lines[i].trim() && !(para.length && isBlockStart(lines[i], lines[i + 1]))) para.push(lines[i++]);
      out.push('<p>' + inline(para.join(' '), from) + '</p>');
    }
    return out.join('\n');
  }
  function list(items, start, from) {
    var indent = items[start].indent;
    var tag = items[start].ordered ? 'ol' : 'ul';
    var html = '<' + tag + '>';
    var i = start;
    while (i < items.length && items[i].indent >= indent) {
      if (items[i].indent > indent) {
        var nested = list(items, i, from);
        html = html.replace(/<\/li>$/, '') + nested.html + '</li>';
        i = nested.next;
        continue;
      }
      var text = items[i].text;
      var task = text.match(/^\[([ xX])\]\s+(.*)$/);
      html += '<li>' + (task ? '<input type="checkbox" disabled' + (task[1] === ' ' ? '' : ' checked') + '> ' + inline(task[2], from) : inline(text, from)) + '</li>';
      i++;
    }
    return { html: html + '</' + tag + '>', next: i };
  }

  // ---- the other tabs ----------------------------------------------------------------------
  function showGaps() {
    var gaps = S.snap.gaps.slice().reverse();
    main.replaceChildren(
      h('h1', { text: 'Gaps' }),
      h('p', { class: 'sub', text: 'Friction the vault’s tooling did not cover, from _gaps.md. Newest first.' }),
      gaps.length ? h('div', { class: 'tw' }, [h('table', {}, [
        h('thead', {}, [h('tr', {}, [h('th', { text: 'Date' }), h('th', { text: 'Gap' })])]),
        h('tbody', {}, gaps.map(function (g) { return h('tr', {}, [h('td', { text: g.date, style: 'white-space:nowrap' }), h('td', { text: g.text })]); }))
      ])]) : h('div', { class: 'empty', text: 'No gaps logged yet.' }),
      h('div', { class: 'hint', text: 'Add one: my-command-tools bundle gap ' + S.snap.vault + ' "<what was missing>"' })
    );
  }

  function showCleanup() {
    var gc = S.snap.gc;
    var max = Math.max.apply(null, [1].concat(gc.ignored.paths.map(function (p) { return p.bytes; })));
    main.replaceChildren(
      h('h1', { text: 'Cleanup' }),
      h('div', { class: 'note', text: 'Report only. Nothing here is deleted, by this page or by bundle gc.' }),
      h('div', { class: 'group', text: 'Ignored paths · ' + gc.ignored.count + ' · ' + size(gc.ignored.totalBytes) }),
      gc.ignored.paths.length ? h('div', { class: 'tw' }, [h('table', {}, [
        h('thead', {}, [h('tr', {}, [h('th', { text: 'Path' }), h('th', { text: 'Files' }), h('th', { text: 'Size' }), h('th', { text: '' })])]),
        h('tbody', {}, gc.ignored.paths.map(function (p) {
          return h('tr', {}, [h('td', { class: 'path', text: p.path }), h('td', { text: p.files }), h('td', { text: size(p.bytes), style: 'white-space:nowrap' }),
            h('td', { style: 'width:30%' }, [h('div', { class: 'bar', style: 'width:' + Math.max(2, (100 * p.bytes) / max) + '%' })])]);
        }))
      ])]) : h('div', { class: 'empty', text: 'Nothing ignored.' }),
      h('div', { class: 'group', text: 'Over 50 MB · ' + gc.oversized.length }),
      gc.oversized.length ? h('div', { class: 'tw' }, [h('table', {}, [h('tbody', {}, gc.oversized.map(function (p) { return h('tr', {}, [h('td', { class: 'path', text: p.path }), h('td', { text: size(p.bytes) })]); }))])]) : h('div', { class: 'empty', text: 'No file over the size ceiling.' }),
      h('div', { class: 'group', text: 'Not updated for ' + gc.staleDays + '+ days · ' + gc.stale.length }),
      gc.stale.length ? h('div', { class: 'tw' }, [h('table', {}, [h('tbody', {}, gc.stale.map(function (p) {
        return h('tr', { class: 'row', 'data-path': p.path, onclick: function () { location.hash = fileHash(p.path); } }, [h('td', {}, [h('a', { href: fileHash(p.path), text: p.path })]), h('td', { text: day(p.updated) }), h('td', { text: p.days + 'd' })]);
      }))])]) : h('div', { class: 'empty', text: 'Nothing stale.' })
    );
    restoreSelection();
  }

  function showHistory() {
    var commits = S.snap.commits;
    main.replaceChildren(
      h('h1', { text: 'History' }),
      h('p', { class: 'sub', text: S.snap.git ? 'Commits in the vault’s nested repo. Only CLI writes are committed; edits made elsewhere are not.' : 'This vault has no nested repo.' }),
      commits.length ? h('div', { class: 'doc' }, commits.map(function (c) {
        return h('div', { class: 'commit' }, [h('span', { class: 'sha', text: c.sha }), ' ', c.subject, h('div', { class: 'meta', text: c.author + ' · ' + c.date.replace('T', ' ').slice(0, 16) })]);
      })) : h('div', { class: 'empty', text: 'No commits.' })
    );
  }

  function showSearch(query) {
    document.getElementById('q').value = query;
    main.replaceChildren(h('div', { class: 'empty', text: 'Searching…' }));
    api('/api/search?id=' + q(S.id) + '&q=' + q(query)).then(function (res) {
      var re = new RegExp(query.replace(/[.*+?^$()|[\]\\{}]/g, '\\$&'), 'ig');
      main.replaceChildren(
        h('h1', { text: 'Search' }),
        h('p', { class: 'sub', text: res.hits.length + (res.hits.length === 1 ? ' file contains' : ' files contain') + ' “' + query + '”. Files .bundleignore excludes are never searched.' }),
        res.hits.length ? h('div', { class: 'tw' }, [h('table', {}, [h('tbody', {}, res.hits.map(function (hit) {
          return h('tr', { class: 'row', 'data-path': hit.path, onclick: function () { location.hash = fileHash(hit.path); } }, [
            h('td', {}, [h('a', { href: fileHash(hit.path), text: hit.title || hit.path }), h('div', { class: 'path', text: hit.path + ':' + hit.line })]),
            h('td', { html: esc(hit.snippet).replace(re, function (m) { return '<mark>' + m + '</mark>'; }) })
          ]);
        }))])]) : h('div', { class: 'empty', text: 'No matches.' })
      );
      restoreSelection();
    }).catch(fail);
  }

  // ---- keyboard ----------------------------------------------------------------------------
  ${keyAction.toString()}
  var help = document.getElementById('help');
  var menu = document.getElementById('menu');
  var narrow = window.matchMedia('(max-width: 760px)');
  narrow.addEventListener('change', function () { if (!narrow.matches) setNav(false); });
  function isField(el) {
    if (!el) return false;
    var tag = el.tagName;
    return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || el.isContentEditable === true;
  }
  function setNav(open) {
    document.body.classList.toggle('nav-open', open);
    menu.setAttribute('aria-expanded', open ? 'true' : 'false');
    menu.setAttribute('aria-label', open ? 'Hide navigation' : 'Show navigation');
  }
  function goBack(view) {
    var back = view === 'file' ? main.querySelector('a.back') : null;
    location.hash = back ? back.getAttribute('href') : '#/' + S.id + '/entries';
  }
  document.addEventListener('keydown', function (e) {
    var t = e.target;
    var view = parse().tab;
    var action = keyAction(e.key, {
      modifier: e.metaKey || e.ctrlKey || e.altKey,
      typing: isField(t),
      onControl: !!t && (t.tagName === 'A' || t.tagName === 'BUTTON'),
      overlay: help.open,
      navOpen: document.body.classList.contains('nav-open') && narrow.matches,
      pendingG: S.pendingG,
      view: view,
      rows: view !== 'file' && rowEls().length > 0
    });
    S.pendingG = false;
    clearTimeout(S.gTimer);
    if (!action) return;
    e.preventDefault();
    if (action === 'g') { S.pendingG = true; S.gTimer = setTimeout(function () { S.pendingG = false; }, 1200); return; }
    if (action.slice(0, 4) === 'tab:') { location.hash = '#/' + S.id + '/' + action.slice(4); return; }
    if (action === 'search') { var box = document.getElementById('q'); box.focus(); box.select(); return; }
    if (action === 'help') { help.showModal(); return; }
    if (action === 'close') { help.close(); return; }
    if (action === 'blur') { t.blur(); return; }
    if (action === 'nav') { setNav(false); menu.focus(); return; }
    if (action === 'back') { goBack(view); return; }
    if (action === 'next') { select(S.sel < 0 ? 0 : S.sel + 1); return; }
    if (action === 'prev') { select(S.sel < 0 ? 0 : S.sel - 1); return; }
    if (action === 'open' && S.sel >= 0) { location.hash = fileHash(rowEls()[S.sel].getAttribute('data-path')); }
  });
  menu.addEventListener('click', function () { setNav(!document.body.classList.contains('nav-open')); });
  document.getElementById('keys').addEventListener('click', function () { help.showModal(); });

  // ---- wiring ------------------------------------------------------------------------------
  ['status', 'tag', 'stale', 'filter'].forEach(function (id) {
    document.getElementById(id).addEventListener('input', function () {
      var r = parse();
      if (r.tab !== 'entries') location.hash = '#/' + S.id + '/entries';
      else render(r);
    });
  });
  document.getElementById('vault').addEventListener('change', function (e) { location.hash = '#/' + e.target.value + '/entries'; });
  document.getElementById('q').addEventListener('keydown', function (e) {
    if (e.key === 'Enter' && e.target.value.trim()) location.hash = '#/' + S.id + '/search/' + q(e.target.value.trim());
  });
  window.addEventListener('hashchange', function () { setNav(false); route(); });

  api('/api/vaults').then(function (res) {
    S.vaults = res.vaults;
    var select = document.getElementById('vault');
    select.replaceChildren.apply(select, res.vaults.map(function (v) {
      var label = v.name + (v.repo ? ' — ' + v.repo.split('/').pop() : '') + (v.bundle ? '' : ' (not a bundle)');
      return h('option', { value: v.id, text: label, title: v.path });
    }));
    route();
  }).catch(fail);
})();
</script>
</body>
</html>
`;
