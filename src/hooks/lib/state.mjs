// Per-session scratch state, which exists so a gate can never wedge a session: a recorded
// denial is not repeated for the same subject, so the worst a gate costs is one corrected
// turn.
import { createHash } from 'node:crypto';
import { closeSync, mkdirSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import { homedir, tmpdir } from 'node:os';
import { join } from 'node:path';
import { recordFire } from './rules.mjs';

/** Scratch, not configuration: under the OS temp dir so it clears itself between boots. */
function stateDir() {
  return join(process.env.MY_COMMAND_HOOK_STATE ?? tmpdir(), 'my-command-hooks');
}

/** @param {string} sessionId @returns {string} */
function stateFile(sessionId) {
  // The replace guards against a session id ever carrying a path separator.
  return join(stateDir(), `${String(sessionId || 'unknown').replace(/[^\w.-]/g, '_')}.json`);
}

/** @param {string} sessionId @returns {Record<string, any>} */
export function load(sessionId) {
  try {
    return JSON.parse(readFileSync(stateFile(sessionId), 'utf8'));
  } catch {
    return {};
  }
}

/** @param {string} sessionId @param {Record<string, any>} state */
export function save(sessionId, state) {
  try {
    mkdirSync(stateDir(), { recursive: true });
    writeFileSync(stateFile(sessionId), JSON.stringify(state));
  } catch {
    // Unwritable scratch degrades the guard to "deny each time it sees the same subject".
  }
}

/**
 * Record a denial and report whether this subject was already denied. `subject` is what is
 * being refused — a file path, a discovery run — so the second identical refusal is
 * suppressed and the call goes through.
 * @param {string} sessionId @param {string} gate @param {string} subject
 * @returns {boolean} true when this gate has already refused this subject
 */
export function alreadyDenied(sessionId, gate, subject) {
  const state = load(sessionId);
  const key = `${gate}:${subject}`;
  if (state[key]) return true;
  state[key] = Date.now();
  save(sessionId, state);
  // A first refusal is the rule firing. Recording it cannot throw, so it cannot change the answer.
  recordFire(`gate/${gate}`);
  return false;
}

/**
 * Claim one agent's only refusal of a subject. The claim is a file created exclusively, because an
 * agent's parallel calls race each other through the shared state file and a lost entry there would
 * refuse the same subject twice. When the claim cannot be recorded it is not granted, so the call
 * goes through.
 * @param {string} sessionId @param {string} agentId @param {string} gate @param {string} subject
 * @returns {boolean} true when the caller may refuse, which happens once
 */
export function claimRefusal(sessionId, agentId, gate, subject) {
  const key = createHash('sha256')
    .update(JSON.stringify([sessionId, agentId, gate, subject]))
    .digest('hex');
  const dir = join(stateDir(), 'claims');
  try {
    mkdirSync(dir, { recursive: true });
    closeSync(openSync(join(dir, key), 'wx'));
    return true;
  } catch {
    return false;
  }
}

/**
 * How many distinct subjects this gate has already refused in this session. The outcome gate needs
 * a ceiling rather than a single shot: it must reach a *second* closing turn, while still
 * terminating.
 * @param {string} sessionId @param {string} gate
 * @returns {number}
 */
export function timesDenied(sessionId, gate) {
  const prefix = `${gate}:`;
  return Object.keys(load(sessionId)).filter((key) => key.startsWith(prefix)).length;
}

/**
 * Forget a gate's denials, so a later violation of the same kind is refused again.
 * Called when the condition that made the denials relevant has ended.
 * @param {string} sessionId @param {string} gate
 */
export function clearGate(sessionId, gate) {
  const state = load(sessionId);
  let changed = false;
  for (const key of Object.keys(state)) {
    if (key.startsWith(`${gate}:`)) {
      delete state[key];
      changed = true;
    }
  }
  if (changed) save(sessionId, state);
}

/** Where a hook may leave a note for the human, outside the transcript. @returns {string} */
export function logPath() {
  const claudeDir = process.env.CLAUDE_CONFIG_DIR || join(homedir(), '.claude');
  return join(claudeDir, 'my-command', 'hooks.log');
}
