// Scope & Strike rules that don't touch the screen: picking targets and
// field words, scoring. Unit-tested in Node (tests/scope.test.js).
// Design: scratchpad/design-scope-strike.md

import { shuffle, hanziDecoys, displayPinyin } from '../shared/decoys.js';
import { overdueBy } from '../shared/progress.js';
import { rankFor } from '../shared/backup.js';

export const SCOPE = {
  MISSION_TARGETS: 10,
  BLITZ_SECONDS: 90,
  FIGURES_START: 6, FIGURES_MAX: 8, RAMP_EVERY_S: 30, RAMP_SPEED: 0.10,
  SHOCK_SPEED: 1.8, SHOCK_SECONDS: 3, RECHAMBER_MS: 600,
  ASSIST_AFTER_WRONG: 3,
  SCOPE_ZOOM: 1.6, AIM_OFFSET_PX: 80,
  SPEED_FULL_MS: 3000, SPEED_FLOOR_MS: 10000,      // Mission points + Speed axis
  BLITZ_BONUS_FULL_MS: 2000, BLITZ_BONUS_ZERO_MS: 8000,
  BLITZ_HIT: 100, BLITZ_BONUS_MAX: 50, BLITZ_WRONG: -50, BLITZ_STRAY: -20,
  STREAK_STEPS: [[10, 3], [6, 2], [3, 1.5]],
  MISSION_MIX: { hard: 4, medium: 2, easy: 1, unplaced: 3 },
  BLITZ_WEIGHTS: { hard: 0.45, medium: 0.25, easy: 0.15, unplaced: 0.15 },
  BLITZ_NO_REPEAT: 6,
  MISSION_STRAY: 10,
};

export { rankFor };

// --- word pool ---

export function poolIds(data, stage, pool = 'unlocked') {
  const stages = Object.keys(data.byStage).map(Number).sort((a, b) => a - b);
  const use = pool === 'all' ? stages : pool === 'current' ? stages.filter(s => s === stage) : stages.filter(s => s <= stage);
  const ids = use.flatMap(s => data.byStage[s] || []);
  return ids.length ? ids : (data.byStage[stages[0]] || []);
}

// --- Mission targets ---

export function pickMission({ ids, currentIds = [], states, today, n = SCOPE.MISSION_TARGETS, rng = Math.random }) {
  const st = id => states[id] || { box: 0 };
  const picked = [];
  const take = (list, k = Infinity) => {
    let added = 0;
    for (const id of list) {
      if (picked.length >= n || added >= k) break;
      if (!picked.includes(id)) { picked.push(id); added++; }
    }
  };
  const byBox = box => ids.filter(id => st(id).box === box)
    .sort((a, b) => overdueBy(st(b), today) - overdueBy(st(a), today) || (st(b).wrong || 0) - (st(a).wrong || 0));
  const cur = new Set(currentIds);
  const unplaced = [
    ...shuffle(ids.filter(id => !st(id).box && cur.has(id)), rng),
    ...shuffle(ids.filter(id => !st(id).box && !cur.has(id)), rng),
  ];
  const mix = SCOPE.MISSION_MIX;
  const hard = byBox(1), med = byBox(2), easy = byBox(3);
  take(hard, mix.hard);
  take(med, mix.medium);
  take(easy, mix.easy);
  take(unplaced, mix.unplaced);
  take([...unplaced, ...hard, ...med, ...easy]);
  return shuffle(picked, rng);
}

// --- Blitz target stream ---

export function blitzPicker({ ids, states, rng = Math.random }) {
  const st = id => states[id] || { box: 0 };
  const groups = {
    hard: ids.filter(id => st(id).box === 1),
    medium: ids.filter(id => st(id).box === 2),
    easy: ids.filter(id => st(id).box === 3),
    unplaced: ids.filter(id => !st(id).box),
  };
  const noRepeat = Math.max(0, Math.min(SCOPE.BLITZ_NO_REPEAT, ids.length - 1));
  const recent = [];
  const fresh = list => list.filter(id => !recent.includes(id));
  return function next() {
    const live = Object.entries(SCOPE.BLITZ_WEIGHTS).filter(([g]) => fresh(groups[g]).length);
    let id;
    if (live.length) {
      const total = live.reduce((a, [, w]) => a + w, 0);
      let r = rng() * total;
      let group = live[live.length - 1][0];
      for (const [g, w] of live) { if ((r -= w) <= 0) { group = g; break; } }
      const options = fresh(groups[group]);
      id = options[Math.floor(rng() * options.length)];
    } else {
      id = ids[Math.floor(rng() * ids.length)];
    }
    recent.push(id);
    while (recent.length > noRepeat) recent.shift();
    return id;
  };
}

// --- words on the field ---

const normPinyin = p => displayPinyin(p).toLowerCase().replace(/[\s']/g, '');
const charLen = h => [...h].length;

// n words for the crowd: the target plus decoys of the same length where
// possible, and never two words that sound exactly the same.
export function fieldWords(target, pool, n, rng = Math.random) {
  const byHanzi = new Map(pool.map(w => [w.hanzi, w]));
  const cands = hanziDecoys(target, pool, 40, rng)
    .map(h => byHanzi.get(h) || { id: null, hanzi: h, pinyin: null, english: null });
  const chosen = [];
  const usedPinyin = new Set([normPinyin(target.pinyin)]);
  const usedHanzi = new Set([target.hanzi]);
  const tryAdd = c => {
    if (chosen.length >= n - 1 || usedHanzi.has(c.hanzi)) return;
    if (c.pinyin && usedPinyin.has(normPinyin(c.pinyin))) return;
    chosen.push(c);
    usedHanzi.add(c.hanzi);
    if (c.pinyin) usedPinyin.add(normPinyin(c.pinyin));
  };
  for (const c of cands) if (charLen(c.hanzi) === charLen(target.hanzi)) tryAdd(c);
  for (const c of cands) tryAdd(c);
  return shuffle([{ ...target, isTarget: true }, ...chosen.map(c => ({ ...c, isTarget: false }))], rng);
}

// --- scoring ---

export function speedPoints(ms) {
  if (ms == null) return 60;
  if (ms <= SCOPE.SPEED_FULL_MS) return 100;
  if (ms >= SCOPE.SPEED_FLOOR_MS) return 60;
  return Math.round(100 - 40 * (ms - SCOPE.SPEED_FULL_MS) / (SCOPE.SPEED_FLOOR_MS - SCOPE.SPEED_FULL_MS));
}

export function missionTargetPoints({ wrong = 0, ms = null, assisted = false, strays = 0 }) {
  let p;
  if (assisted || wrong >= SCOPE.ASSIST_AFTER_WRONG) p = 0;
  else if (wrong === 2) p = 20;
  else if (wrong === 1) p = 40;
  else p = speedPoints(ms);
  return Math.max(0, p - SCOPE.MISSION_STRAY * strays);
}

export function multiplier(streak) {
  for (const [min, m] of SCOPE.STREAK_STEPS) if (streak >= min) return m;
  return 1;
}

export function blitzHitPoints(ms, streakIncludingThisHit) {
  let bonus = 0;
  if (ms != null) {
    if (ms <= SCOPE.BLITZ_BONUS_FULL_MS) bonus = SCOPE.BLITZ_BONUS_MAX;
    else if (ms < SCOPE.BLITZ_BONUS_ZERO_MS) bonus = Math.round(SCOPE.BLITZ_BONUS_MAX * (1 - (ms - SCOPE.BLITZ_BONUS_FULL_MS) / (SCOPE.BLITZ_BONUS_ZERO_MS - SCOPE.BLITZ_BONUS_FULL_MS)));
  }
  return Math.round((SCOPE.BLITZ_HIT + bonus) * multiplier(streakIncludingThisHit));
}

// words found in a 90-second Blitz (first guesses; tune after real play)
export function blitzRank(found) {
  if (found >= 23) return 'S';
  if (found >= 18) return 'A';
  if (found >= 14) return 'B';
  if (found >= 9) return 'C';
  if (found >= 6) return 'D';
  return 'F';
}

// targets: [{ firstOk, firstMs }] in order; strays: total stray shots.
// longestStreak: the game's own count (clean hits in a row, broken by stray
// shots too); when left out it's worked out from first-shot hits alone.
export function axes(targets, strays, mode, longestStreak = null) {
  const n = targets.length;
  const firstHits = targets.filter(t => t.firstOk);
  const accuracy = n ? Math.round(100 * firstHits.length / n) : 0;
  const timed = firstHits.filter(t => t.firstMs != null);
  let speed = 0;
  if (timed.length) {
    const avg = timed.reduce((a, t) => a + t.firstMs, 0) / timed.length;
    const f = (avg - SCOPE.SPEED_FULL_MS) / (SCOPE.SPEED_FLOOR_MS - SCOPE.SPEED_FULL_MS);
    speed = Math.round(100 * Math.min(1, Math.max(0, 1 - f)) * (accuracy / 100));
  }
  let longest = 0, run = 0;
  for (const t of targets) { run = t.firstOk ? run + 1 : 0; longest = Math.max(longest, run); }
  if (longestStreak != null) longest = longestStreak;
  const streak = Math.min(100, Math.round(100 * longest / (mode === 'blitz' ? 15 : SCOPE.MISSION_TARGETS)));
  const focus = Math.max(0, 100 - 15 * strays);
  return { accuracy, speed, streak, focus, longest, avgMs: timed.length ? timed.reduce((a, t) => a + t.firstMs, 0) / timed.length : null };
}
