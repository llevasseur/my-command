#!/usr/bin/env node
// Hold the GPT model family each Codex skill names for a job to the one table that decides it,
// "Codex model families" in docs/specs/subagent-definitions.md. Family names only: a skill picks
// the newest version at run time, so a new model release never touches this check.
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const SPEC = join('docs', 'specs', 'subagent-definitions.md');

/** The section a routed skill carries, identical in each, on how to pick a family's newest model. */
const RULE_HEADING = '## Agent models on Codex';

/**
 * @typedef {{job: string, skills: string[], family: string | null}} Row
 *   `family` is null for a job that inherits the main thread's model.
 */

/**
 * The rows of the spec's table.
 * @param {string} spec
 * @returns {Row[]}
 */
export function familyTable(spec) {
  const section = spec.split(/^## /m).find((part) => part.startsWith('Codex model families\n')) ?? '';
  const rows = section
    .split('\n')
    .filter((line) => line.startsWith('|'))
    .slice(2);
  if (rows.length === 0) throw new Error(`${SPEC} has no table under "## Codex model families"`);
  return rows.map((line) => {
    const [job, skills, model] = line
      .split('|')
      .slice(1, -1)
      .map((cell) => cell.trim());
    const family = /^newest ([A-Z][a-z]+)$/.exec(model ?? '')?.[1] ?? null;
    if (family === null && model !== 'inherit') {
      throw new Error(`${SPEC}: the ${job} row says "${model}"; write "inherit" or "newest <Family>", with no version`);
    }
    return { job, skills: [...skills.matchAll(/\$([a-z-]+)/g)].map((match) => match[1]), family };
  });
}

/**
 * Every way the skills and the table disagree.
 * @param {string} spec @param {Map<string, string>} skills skill name to its `SKILL.md`
 * @returns {string[]}
 */
export function familyProblems(spec, skills) {
  /** @type {string[]} */
  const problems = [];
  const rows = familyTable(spec);
  /** @type {Map<string, string>} */
  const wanted = new Map();
  for (const { job, skills: names, family } of rows) {
    for (const name of names) {
      if (!skills.has(name)) problems.push(`${SPEC} routes the ${job} in $${name}, which is not a skill`);
      if (family) wanted.set(`${name}/${job}`, family);
    }
  }

  /** @type {Map<string, string>} */
  const rules = new Map();
  for (const [name, raw] of skills) {
    const file = `skills/${name}/SKILL.md`;
    const text = raw.replace(/\s+/g, ' ');
    const version = /\bgpt-\d[\w.-]*/i.exec(text);
    if (version) problems.push(`${file} names the model ${version[0]}; name a family and let the run pick the version`);

    const named = [...text.matchAll(/the ([a-z ]+?) runs on the newest ([A-Z][a-z]+)/g)];
    if (named.length !== [...text.matchAll(/the newest [A-Z][a-z]+/g)].length) {
      problems.push(`${file} names a family outside the form "the <job> runs on the newest <Family>"`);
    }
    /** @type {Set<string>} */
    const seen = new Set();
    for (const [, job, family] of named) {
      seen.add(job);
      const want = wanted.get(`${name}/${job}`);
      if (want !== family) {
        problems.push(`${file} runs the ${job} on ${family}, but ${SPEC} says ${want ?? 'nothing for that job'}`);
      }
    }
    for (const [key, family] of wanted) {
      const [skill, job] = key.split('/');
      if (skill === name && !seen.has(job))
        problems.push(`${file} no longer says the ${job} runs on the newest ${family}`);
    }

    const rule = raw.split(/^(?=## )/m).find((part) => part.startsWith(`${RULE_HEADING}\n`));
    if (rule) rules.set(name, rule);
    if (named.length > 0 && !rule) problems.push(`${file} names a family without the "${RULE_HEADING}" section`);
    if (named.length === 0 && rule) problems.push(`${file} carries "${RULE_HEADING}" but names no family`);
  }
  if (new Set(rules.values()).size > 1) {
    problems.push(`"${RULE_HEADING}" differs between ${[...rules.keys()].join(', ')}; keep one text in all of them`);
  }
  return problems;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const skills = new Map(
    readdirSync(join(ROOT, 'skills'), { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => [entry.name, readFileSync(join(ROOT, 'skills', entry.name, 'SKILL.md'), 'utf8')]),
  );
  const problems = familyProblems(readFileSync(join(ROOT, SPEC), 'utf8'), skills);
  for (const problem of problems) console.error(`::error::${problem}.`);
  if (problems.length > 0) process.exit(1);
  console.log('check-codex-models: every Codex skill names the model families the spec decides.');
}
