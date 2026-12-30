import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { copilotSkill } from '../src/copilot/patch.mjs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const skill = (name) => read(`skills/${name}/SKILL.md`);

test('the whole PR chain uses one Codex pause and ownership contract', () => {
  for (const name of ['god', 'task', 'review', 'fb', 'pr']) {
    assert.match(skill(name), /section codex-t3-host.*pauses without `RETURN`/);
    assert.doesNotMatch(copilotSkill(name, skill(name)), /codex-t3-host/);
  }
  const host = read('src/toolkit/sections/codex-t3-host.md');
  for (const rule of [
    '--existing --adopt --bootstrap',
    '--mc-worktree',
    'continuationPrompt',
    'existing branch never takes a handoff',
    'unwatch_pull_request',
    'exact head',
    'no `RETURN`',
    'never hand',
  ])
    assert.ok(host.includes(rule), rule);
  assert.match(skill('god'), /--match-head-commit/);
  assert.match(skill('god'), /fallback.*reason/);
});

test('verification carries map gaps, scratch isolation and model choices through handback', () => {
  for (const name of ['task', 'verify']) {
    assert.match(skill(name), /outside every checkout/);
    assert.match(skill(name), /every added or changed feature map file/);
    assert.match(skill(name), /verifier runs on the newest Terra/);
  }
  assert.match(skill('task'), /finisher runs on the newest Luna/);
  for (const name of ['god', 'task']) assert.doesNotMatch(skill(name), /Claude Code transcripts only/);
});
