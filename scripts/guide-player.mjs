// The walkthrough player has one source: the skeleton in src/references/artifact.md. Every
// walkthrough under docs/guide/walkthroughs/ (tools/ included) carries a copy of its <style> block and of its
// player script, from `// ── Player: keep as is` to the end of that script. A build overwrites
// both copies with the template's, so a player fix reaches every walkthrough without a rebuild.
//
// It also holds the guide's motion rule: anything that moves animates transform or opacity, so
// the compositor runs it and the main thread neither lays out nor paints while it plays.
// `motionProblems` reports the patterns that break that rule.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

export const TEMPLATE_PATH = join('src', 'references', 'artifact.md');
export const CODEX_TEMPLATE_PATH = join('skills', 'artifact', 'references', 'player.md');
const PLAYER_MARK = '// ── Player: keep as is';

/** The `<style>` block and the player script of a page or of the template, or null for a part it lacks. */
export const playerParts = (text) => {
  const s = text.indexOf('<style>');
  // The last one: a walkthrough of /artifact may quote the template, mark included, above its own.
  const p = text.lastIndexOf(PLAYER_MARK);
  return {
    style: s < 0 ? null : text.slice(s, text.indexOf('</style>', s)),
    player: p < 0 ? null : text.slice(p, text.indexOf('</script>', p)),
  };
};

const template = (root) => {
  const path = join(root, TEMPLATE_PATH);
  if (!existsSync(path)) return null;
  // Read from the skeleton on: the prose above it may name `<style>` itself.
  const text = readFileSync(path, 'utf8');
  return playerParts(text.slice(Math.max(0, text.indexOf('## The skeleton'))));
};

/** The walkthrough with the template's style and player in place of its own. */
export const syncPlayer = (root, html) => {
  const tpl = template(root);
  if (!tpl?.style || !tpl.player) return html;
  const own = playerParts(html);
  let out = html;
  if (own.style !== null) out = out.replace(own.style, () => tpl.style);
  if (own.player !== null) out = out.replace(own.player, () => tpl.player);
  return out;
};

/** A walkthrough whose style or player differs from the template's. */
export const playerProblems = (root, name, html) => {
  const tpl = template(root);
  if (!tpl?.style || !tpl.player) return [];
  const own = playerParts(html);
  const stale = ['style', 'player'].filter((part) => own[part] !== tpl[part]);
  return stale.length
    ? [
        `docs/guide/walkthroughs/${name}.html carries a stale ${stale.join(' and ')}; run \`node scripts/build-guide.mjs\``,
      ]
    : [];
};

// Each pattern moves something on the main thread, or repaints while it plays.
const MOTION_RULES = [
  [
    /<animate(?:Motion|Transform)?\b/,
    'SMIL animation (<animate…>) repaints the SVG every frame; animate an HTML element with transform',
  ],
  [/animejs|\banime\(/, 'anime.js writes styles from JavaScript every frame; use a CSS animation or element.animate()'],
  [/transition\s*:[^;}"'`]*\ball\b/, '`transition: all` also animates layout properties; name the properties'],
  [
    /transition\s*:[^;}"'`]*\b(?:width|height|top|left|right|bottom|margin|padding)\b/,
    'a transition on a layout property lays the page out every frame; animate transform',
  ],
];
// The properties a @keyframes block may animate.
const KEYFRAME_OK = new Set(['opacity', 'transform', 'translate', 'scale', 'rotate', 'offset', 'visibility']);

const scan = (where, raw) => {
  // Quoted source is text, not page code; blank it out but keep its lines so line numbers hold.
  const text = raw.replace(/<script type="text\/plain"[\s\S]*?<\/script>/g, (block) => block.replace(/[^\n]/g, ''));
  const problems = [];
  const lines = text.split('\n');
  lines.forEach((line, k) => {
    for (const [re, why] of MOTION_RULES) if (re.test(line)) problems.push(`${where}:${k + 1}: ${why}`);
  });
  for (const m of text.matchAll(/@keyframes\s+([\w-]+)\s*\{((?:[^{}]*\{[^{}]*\})*)[^{}]*\}/g)) {
    const props = [...m[2].matchAll(/([\w-]+)\s*:/g)].map((p) => p[1]);
    const bad = props.filter((p) => !KEYFRAME_OK.has(p));
    if (bad.length) {
      const line = text.slice(0, m.index).split('\n').length;
      problems.push(
        `${where}:${line}: @keyframes ${m[1]} animates ${[...new Set(bad)].join(', ')}; animate transform or opacity`,
      );
    }
  }
  return problems;
};

/** Motion-rule problems in the guide, the player template and every walkthrough, plus template drift. */
export const motionProblems = (root) => {
  const files = [join('docs', 'guide', 'index.html'), TEMPLATE_PATH];
  // Command walkthroughs, then the tool walkthroughs one folder down.
  for (const sub of [['walkthroughs'], ['walkthroughs', 'tools']]) {
    const dir = join(root, 'docs', 'guide', ...sub);
    if (!existsSync(dir)) continue;
    for (const f of readdirSync(dir)
      .filter((f) => f.endsWith('.html'))
      .sort())
      files.push(join('docs', 'guide', ...sub, f));
  }
  const read = (f) => {
    const text = readFileSync(join(root, f), 'utf8');
    if (f !== TEMPLATE_PATH) return text;
    // The template's prose may name what it forbids; only its skeleton is page code.
    const at = text.indexOf('## The skeleton');
    return at < 0 ? text : text.slice(0, at).replace(/[^\n]/g, '') + text.slice(at);
  };
  const problems = files.filter((f) => existsSync(join(root, f))).flatMap((f) => scan(f, read(f)));
  const a = join(root, TEMPLATE_PATH);
  const b = join(root, CODEX_TEMPLATE_PATH);
  if (existsSync(a) && existsSync(b) && readFileSync(a, 'utf8') !== readFileSync(b, 'utf8')) {
    problems.push(`${CODEX_TEMPLATE_PATH} differs from ${TEMPLATE_PATH}; copy the template over it`);
  }
  return problems;
};
