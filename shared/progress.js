// Progress store shared by every C Train game.
//
// On the phone, progress = a baseline snapshot + the answer log since then.
// Boxes, due dates and streaks are always recalculated from those two, so
// rule changes in config.js re-sort every word from history.

import { CONFIG } from './config.js';

export const KEYS = {
  attempts: 'ctrain.v1.attempts',
  baseline: 'ctrain.v1.baseline',
  settings: 'ctrain.v1.settings',
  meta: 'ctrain.v1.meta',
  outbox: 'ctrain.v1.outbox',
  backupLog: 'ctrain.v1.backupLog',
};

function memoryStorage() {
  const m = new Map();
  return {
    getItem: k => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)); },
    removeItem: k => { m.delete(k); },
  };
}

function detectStorage() {
  try {
    const s = globalThis.localStorage;
    s.setItem('__ctrain_test', '1');
    s.removeItem('__ctrain_test');
    return s;
  } catch {
    return memoryStorage(); // private mode etc.: works for the session, nothing persists
  }
}

let store = detectStorage();
let stateCache = null;

export function useStorage(s) { store = s || memoryStorage(); stateCache = null; }
export function storageIsPersistent() { return store === globalThis.localStorage; }

export function read(key, fallback) {
  try {
    const v = store.getItem(key);
    return v == null ? fallback : JSON.parse(v);
  } catch { return fallback; }
}

export function write(key, value) {
  try { store.setItem(key, JSON.stringify(value)); return true; }
  catch (e) { console.warn('C Train: could not save', key, e); return false; }
}

export function remove(key) {
  try { store.removeItem(key); } catch { /* ignore */ }
}

// Local calendar day number (days since 1970 in the phone's time zone).
export function dayNumber(t = Date.now()) {
  const offset = new Date(t).getTimezoneOffset() * 60000;
  return Math.floor((t - offset) / 86400000);
}

export function dayToDate(day) {
  const d = new Date(day * 86400000);
  return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
}

function randomId() {
  return Math.random().toString(36).slice(2, 8);
}

// --- settings & meta ---

export function settings() {
  const s = read(KEYS.settings, null) || {};
  const merged = { stage: 1, autoUnlock: true, pinHash: null, deviceId: null, deviceName: '', ...s };
  if (!merged.deviceId) {
    merged.deviceId = randomId();
    write(KEYS.settings, merged);
  }
  return merged;
}

export function saveSettings(patch) {
  const next = { ...settings(), ...patch };
  write(KEYS.settings, next);
  return next;
}

export function meta() {
  return { bests: {}, days: [], runs: [], lastRun: null, lastScope: null, lineup: null, restoredAt: null, unlockNotice: null, ...(read(KEYS.meta, null) || {}) };
}

export function saveMeta(m) { write(KEYS.meta, m); }

export function attempts() { return read(KEYS.attempts, []); }

function baseline() { return read(KEYS.baseline, null) || { v: 1, words: {} }; }

export const DEVICE_NAME_MAX = 30;

export function setDeviceName(name) {
  return saveSettings({ deviceName: String(name || '').replace(/\s+/g, ' ').trim().slice(0, DEVICE_NAME_MAX) });
}

// "Leo's iPhone (k3x9qa)", or just the random id when no name is set.
export function deviceLabel(s = settings()) {
  return s.deviceName ? `${s.deviceName} (${s.deviceId})` : s.deviceId;
}

// --- word state ---

export function emptyState() {
  return { box: 0, hardStreak: 0, seen: 0, wrong: 0, lastSeenDay: null, sightOk: null, sightMs: null, soundOk: null, soundMs: null, lastWrong: false };
}

const bit = v => (v == null ? null : v ? 1 : 0);
const tenths = ms => (ms == null ? null : Math.round(ms / 100));

export function stateToArr(s) {
  return [s.box, s.hardStreak, s.seen, s.wrong, s.lastSeenDay, bit(s.sightOk), tenths(s.sightMs), bit(s.soundOk), tenths(s.soundMs)];
}

export function arrToState(a) {
  return {
    ...emptyState(),
    box: a[0] ?? 0,
    hardStreak: a[1] ?? 0,
    seen: a[2] ?? 0,
    wrong: a[3] ?? 0,
    lastSeenDay: a[4] ?? null,
    sightOk: a[5] == null ? null : !!a[5],
    sightMs: a[6] == null ? null : a[6] * 100,
    soundOk: a[7] == null ? null : !!a[7],
    soundMs: a[8] == null ? null : a[8] * 100,
    lastWrong: a[5] === 0,
  };
}

const isFast = ms => ms != null && ms <= CONFIG.FAST_MS;

// Apply one run's counted answers for one word. Exported for tests.
export function applyRun(st, runAttempts) {
  const counted = runAttempts.filter(a => a.counted);
  if (!counted.length) return st;
  const day = dayNumber(Math.max(...counted.map(a => a.t)));
  st.seen += 1;
  st.lastSeenDay = day;
  const anyWrong = counted.some(a => !a.ok);
  if (anyWrong) st.wrong += 1;
  st.lastWrong = anyWrong;

  const triage = counted.filter(a => a.g === 'triage');
  const other = counted.filter(a => a.g !== 'triage');

  // Other games: any miss sends the word to Hard; hits only count as "seen".
  if (other.some(a => !a.ok)) {
    st.box = 1;
    st.hardStreak = 0;
    if (!triage.length) return st;
  }
  if (!triage.length) return st;

  const sight = triage.find(a => a.d === 'sight');
  const sound = triage.find(a => a.d === 'sound');
  if (sight) { st.sightOk = sight.ok; st.sightMs = sight.ok ? sight.ms : null; }
  if (sound) { st.soundOk = sound.ok; st.soundMs = sound.ok ? sound.ms : null; }

  let cand;
  if (sight) {
    if (!sight.ok) cand = 1;
    else if (sound) cand = sound.ok && isFast(sight.ms) && isFast(sound.ms) ? 3 : 2;
    else cand = st.box === 3 && isFast(sight.ms) ? 3 : 2; // run quit before Sound
  } else if (sound) {
    cand = sound.ok ? (st.box || 2) : Math.min(st.box || 2, 2);
  } else {
    return st;
  }

  if (st.box === 1 && !other.some(a => !a.ok)) {
    if (sight && sight.ok) {
      st.hardStreak += 1;
      if (st.hardStreak >= CONFIG.HARD_EXIT_STREAK) { st.box = cand; st.hardStreak = 0; }
    } else if (sight) {
      st.hardStreak = 0;
    }
  } else if (st.box !== 1) {
    st.box = cand;
    if (cand === 1) st.hardStreak = 0;
  }
  return st;
}

function computeStates() {
  const states = {};
  for (const [id, arr] of Object.entries(baseline().words || {})) states[id] = arrToState(arr);
  const byWord = new Map();
  for (const a of attempts()) {
    if (!byWord.has(a.w)) byWord.set(a.w, new Map());
    const runs = byWord.get(a.w);
    if (!runs.has(a.run)) runs.set(a.run, []);
    runs.get(a.run).push(a);
  }
  for (const [id, runs] of byWord) {
    const st = states[id] || (states[id] = emptyState());
    for (const list of runs.values()) applyRun(st, list);
  }
  return states;
}

export function states() {
  if (!stateCache) stateCache = computeStates();
  return stateCache;
}

export function state(id) { return states()[id] || emptyState(); }

export function invalidate() { stateCache = null; }

export function logAttempt(a) {
  const list = attempts();
  list.push(a);
  write(KEYS.attempts, list);
  stateCache = null;
}

export function newRunId() {
  return `r_${Date.now().toString(36)}`;
}

// --- scheduling ---

export function isDue(st, today = dayNumber()) {
  if (!st || !st.box) return false;
  if (st.box === 1) return true;
  return today - (st.lastSeenDay ?? today) >= CONFIG.DUE_DAYS[st.box];
}

export function overdueBy(st, today = dayNumber()) {
  return today - (st.lastSeenDay ?? today) - CONFIG.DUE_DAYS[st.box || 1];
}

export function boxCounts(ids) {
  const c = { 0: 0, 1: 0, 2: 0, 3: 0 };
  for (const id of ids) c[state(id).box] += 1;
  return c;
}

export function streakDays(today = dayNumber()) {
  const days = new Set(meta().days);
  let d = days.has(today) ? today : today - 1;
  let n = 0;
  while (days.has(d)) { n++; d--; }
  return n;
}

// --- runs ---

const MODE_CODE = { placement: 'l', practice: 'p' };
export const MODE_NAME = { l: 'placement', p: 'practice' };

export function recordRun(run) {
  const m = meta();
  const today = dayNumber();
  m.runs.push([today, MODE_CODE[run.mode] || run.mode, run.score, run.sight, run.sound, run.speed, run.rematch, run.durationSec]);
  if (m.runs.length > 500) m.runs = m.runs.slice(-500);
  if (!m.days.includes(today)) m.days.push(today);
  const prevBest = m.bests[run.mode] ?? null;
  const isBest = prevBest == null || run.score > prevBest;
  if (isBest) m.bests[run.mode] = run.score;
  m.lastRun = { ...run, t: Date.now() };
  saveMeta(m);
  return { isBest, prevBest };
}

// Scope & Strike runs: [day, 'sm'|'sb', score, accuracy, speed, streak, focus, seconds].
// Bests are kept under their own keys so they never mix with Triage's.
export function recordScopeRun(run) {
  const m = meta();
  const today = dayNumber();
  m.runs.push([today, run.mode === 'mission' ? 'sm' : 'sb', run.score, run.accuracy, run.speed, run.streak, run.focus, run.durationSec]);
  if (m.runs.length > 500) m.runs = m.runs.slice(-500);
  if (!m.days.includes(today)) m.days.push(today);
  const key = `scope-${run.mode}`;
  const prevBest = m.bests[key] ?? null;
  const isBest = prevBest == null || run.score > prevBest;
  if (isBest) m.bests[key] = run.score;
  const prevStreak = m.bests['scope-streak'] ?? null;
  const streakBest = run.longest != null && (prevStreak == null || run.longest > prevStreak);
  if (streakBest) m.bests['scope-streak'] = run.longest;
  m.lastScope = { ...run, t: Date.now() };
  saveMeta(m);
  return { isBest, prevBest, streakBest, prevStreak };
}

// --- snapshot, restore, compaction (see design §8) ---

// --- Mandarin Lineup ---
// meta.lineup = { patterns: { id: { box, clean, lastCleanSeason, t } },
//   history: { levelId: { seasons, good, best } }, flags: [...], last, recent: [vpIds] }
export function lineupState() {
  return { patterns: {}, history: {}, flags: [], last: null, recent: [], ...(meta().lineup || {}) };
}

export function saveLineupState(l) {
  const m = meta();
  m.lineup = l;
  saveMeta(m);
}

// run: { level, score, rank, order, words, clean, pace, durationSec, … }
// patterns: the updated pattern states (worked out by lineup/engine.js).
export function recordLineupRun(run, patterns, { goodScore = 80 } = {}) {
  const m = meta();
  const today = dayNumber();
  m.runs.push([today, `l${run.level[0]}`, run.score, run.order, run.words, run.clean, run.pace, run.durationSec]);
  if (m.runs.length > 500) m.runs = m.runs.slice(-500);
  if (!m.days.includes(today)) m.days.push(today);
  const key = `lineup-${run.level}`;
  const prevBest = m.bests[key] ?? null;
  const isBest = prevBest == null || run.score > prevBest;
  if (isBest) m.bests[key] = run.score;
  const l = { patterns: {}, history: {}, flags: [], last: null, recent: [], ...(m.lineup || {}) };
  l.patterns = patterns;
  const h = l.history[run.level] || { seasons: 0, good: 0, best: 0 };
  l.history[run.level] = {
    seasons: h.seasons + 1,
    good: h.good + (run.score >= goodScore ? 1 : 0),
    best: Math.max(h.best, run.score),
  };
  l.last = { ...run, t: Date.now() };
  m.lineup = l;
  saveMeta(m);
  return { isBest, prevBest, history: l.history };
}

function mergeLineup(a, b) {
  if (!a) return b || null;
  if (!b) return a;
  const patterns = { ...a.patterns };
  for (const [id, st] of Object.entries(b.patterns || {})) {
    if (!patterns[id] || (st.t || 0) > (patterns[id].t || 0)) patterns[id] = st;
  }
  const history = { ...a.history };
  for (const [lv, h] of Object.entries(b.history || {})) {
    const x = history[lv] || { seasons: 0, good: 0, best: 0 };
    history[lv] = { seasons: Math.max(x.seasons, h.seasons), good: Math.max(x.good, h.good), best: Math.max(x.best, h.best) };
  }
  const flagKeys = new Set();
  const flags = [...(a.flags || []), ...(b.flags || [])].filter(f => !flagKeys.has(f.hanzi) && flagKeys.add(f.hanzi)).slice(-20);
  const last = (b.last?.t || 0) > (a.last?.t || 0) ? b.last : a.last;
  return { patterns, history, flags, last, recent: a.recent || [] };
}

export function snapshot() {
  const s = settings();
  const m = meta();
  const words = {};
  for (const [id, st] of Object.entries(states())) {
    if (st.seen > 0 || st.box > 0) words[id] = stateToArr(st);
  }
  return {
    v: 1,
    t: Date.now(),
    device: s.deviceId,
    settings: { stage: s.stage, autoUnlock: s.autoUnlock, pinHash: s.pinHash, deviceName: s.deviceName || '' },
    bests: m.bests,
    days: m.days.slice(-400),
    runs: m.runs.slice(-100),
    lineup: m.lineup ? { patterns: m.lineup.patterns, history: m.lineup.history, flags: m.lineup.flags, last: m.lineup.last } : null,
    words,
  };
}

export function mergeSnapshots(local, incoming) {
  const words = { ...local.words };
  for (const [id, arr] of Object.entries(incoming.words || {})) {
    const mine = words[id];
    if (!mine) { words[id] = arr; continue; }
    const dayIn = arr[4] ?? -1, dayMine = mine[4] ?? -1;
    if (dayIn > dayMine || (dayIn === dayMine && (arr[2] ?? 0) > (mine[2] ?? 0))) words[id] = arr;
  }
  const newer = (incoming.t || 0) > (local.t || 0) ? incoming : local;
  const bests = { ...local.bests };
  for (const [k, v] of Object.entries(incoming.bests || {})) bests[k] = Math.max(v, bests[k] ?? -Infinity);
  const days = [...new Set([...(local.days || []), ...(incoming.days || [])])].sort((a, b) => a - b);
  const runKeys = new Set();
  const runs = [...(local.runs || []), ...(incoming.runs || [])].filter(r => {
    const k = JSON.stringify(r);
    if (runKeys.has(k)) return false;
    runKeys.add(k);
    return true;
  }).sort((a, b) => a[0] - b[0]);
  return {
    v: 1,
    t: Math.max(local.t || 0, incoming.t || 0),
    device: local.device,
    settings: {
      stage: Math.max(local.settings?.stage || 1, incoming.settings?.stage || 1),
      autoUnlock: newer.settings?.autoUnlock ?? true,
      pinHash: local.settings?.pinHash || incoming.settings?.pinHash || null,
      // a phone keeps its own name; a restore only fills it in when blank
      deviceName: local.settings?.deviceName || incoming.settings?.deviceName || '',
    },
    bests,
    days,
    runs,
    lineup: mergeLineup(local.lineup, incoming.lineup),
    words,
  };
}

function adoptSnapshot(snap, extraMeta = {}) {
  write(KEYS.baseline, { v: 1, words: snap.words });
  write(KEYS.attempts, []);
  saveSettings({ stage: snap.settings.stage, autoUnlock: snap.settings.autoUnlock, pinHash: snap.settings.pinHash, deviceName: snap.settings.deviceName || '' });
  const m = meta();
  saveMeta({ ...m, bests: snap.bests, days: snap.days, runs: snap.runs, lineup: snap.lineup ?? m.lineup ?? null, ...extraMeta });
  stateCache = null;
}

export function hasProgress() {
  return attempts().length > 0 || Object.keys(baseline().words || {}).length > 0;
}

export function restore(incoming) {
  if (!incoming || incoming.v !== 1 || typeof incoming.words !== 'object') {
    throw new Error('That backup is not in a format this version understands.');
  }
  const merged = mergeSnapshots(snapshot(), incoming);
  adoptSnapshot(merged, { restoredAt: incoming.t || Date.now() });
  return merged;
}

export function compact() {
  const snap = snapshot();
  write(KEYS.baseline, { v: 1, words: snap.words });
  write(KEYS.attempts, []);
  stateCache = null;
}

export function maybeCompact() {
  if (attempts().length > CONFIG.COMPACT_AT) compact();
}

export function resetWords(ids) {
  const set = new Set(ids);
  const b = baseline();
  for (const id of set) delete b.words[id];
  write(KEYS.baseline, b);
  write(KEYS.attempts, attempts().filter(a => !set.has(a.w)));
  stateCache = null;
}
