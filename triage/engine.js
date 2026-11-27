// Hanzi Triage rules that don't touch the screen: picking cards, building
// questions, scoring. Kept separate so they can be unit-tested in Node.

import { CONFIG } from '../shared/config.js';
import { shuffle, displayPinyin, toneVariants, meaningDecoys, hanziDecoys } from '../shared/decoys.js';
import { isDue, overdueBy } from '../shared/progress.js';

export const SET_NAMES = ['Sight', 'Sound', 'Rematch'];

// --- scoring ---

export function points(ok, idk, ms) {
  if (idk) return CONFIG.IDK_POINTS;
  if (!ok) return 0;
  if (ms == null) return 60;
  if (ms <= CONFIG.SCORE_FULL_MS) return 100;
  if (ms >= CONFIG.SCORE_FLOOR_MS) return 60;
  const f = (ms - CONFIG.SCORE_FULL_MS) / (CONFIG.SCORE_FLOOR_MS - CONFIG.SCORE_FULL_MS);
  return Math.round(100 - 40 * f);
}

export function summarizeSet(results) {
  const total = results.length;
  const correct = results.filter(r => r.ok).length;
  const idk = results.filter(r => r.idk).length;
  const timed = results.filter(r => r.ok && r.ms != null);
  const avgMs = timed.length ? timed.reduce((a, r) => a + r.ms, 0) / timed.length : null;
  const score = total ? Math.round(results.reduce((a, r) => a + r.pts, 0) / total) : 0;
  return { score, correct, total, idk, avgMs };
}

// Speed axis: average time on correct answers (2 s or less = 100, 8 s or
// more = 0), scaled by accuracy so a few fast lucky guesses don't score high.
export function speedAxis(results) {
  const timed = results.filter(r => r.ok && r.ms != null);
  if (!timed.length) return 0;
  const avg = timed.reduce((a, r) => a + r.ms, 0) / timed.length;
  const f = (avg - CONFIG.SCORE_FULL_MS) / (CONFIG.SCORE_FLOOR_MS - CONFIG.SCORE_FULL_MS);
  const accuracy = results.filter(r => r.ok).length / results.length;
  return Math.round(100 * Math.min(1, Math.max(0, 1 - f)) * accuracy);
}

// --- choosing the 10 cards ---

export function pickCards({ mode, ids, currentIds = [], states, today, n = CONFIG.QUESTIONS_PER_SET }) {
  const st = id => states[id] || { box: 0 };
  const picked = [];
  const take = list => { for (const id of list) { if (picked.length >= n) break; if (!picked.includes(id)) picked.push(id); } };
  const unseenCurrent = currentIds.filter(id => !st(id).box);
  const unseenOther = ids.filter(id => !st(id).box && !currentIds.includes(id));

  const byOverdue = box => ids
    .filter(id => st(id).box === box && isDue(st(id), today))
    .sort((a, b) => overdueBy(st(b), today) - overdueBy(st(a), today) || (st(b).wrong || 0) - (st(a).wrong || 0));

  if (mode === 'placement') {
    take(unseenCurrent);
    take(unseenOther);
  }
  if (picked.length < n) {
    const mix = CONFIG.PRACTICE_MIX;
    const hard = byOverdue(1), med = byOverdue(2), easy = byOverdue(3);
    const room = n - picked.length;
    const scale = mode === 'practice' ? 1 : room / n;
    take(hard.slice(0, Math.round(mix.hard * scale) || (room ? 1 : 0)));
    take(med.slice(0, Math.round(mix.medium * scale)));
    take(easy.slice(0, Math.round(mix.easy * scale)));
    // fill: new words, then any remaining due, then least recently seen
    take(unseenCurrent);
    take(unseenOther);
    take([...hard, ...med, ...easy]);
    take(ids.filter(id => st(id).box).sort((a, b) => (st(a).lastSeenDay ?? 0) - (st(b).lastSeenDay ?? 0)));
  }
  return picked.slice(0, n);
}

// --- questions ---

export function buildQuestion(word, dir, pool, rng = Math.random) {
  let options, prompt, promptKind, optKind;
  if (dir === 'sight') {
    prompt = word.hanzi; promptKind = 'han'; optKind = 'en';
    options = [{ label: word.english, correct: true }, ...meaningDecoys(word, pool, 3, rng).map(w => ({ label: w.english, correct: false }))];
  } else if (dir === 'sound') {
    prompt = word.hanzi; promptKind = 'han'; optKind = 'py';
    const decoys = word.decoys_pinyin && word.decoys_pinyin.length ? word.decoys_pinyin.slice(0, 3) : toneVariants(word.pinyin, 3, rng);
    options = [{ label: displayPinyin(word.pinyin), correct: true }, ...decoys.map(p => ({ label: p, correct: false }))];
  } else {
    prompt = displayPinyin(word.pinyin); promptKind = 'py'; optKind = 'han';
    options = [{ label: word.hanzi, correct: true }, ...hanziDecoys(word, pool, 3, rng).map(h => ({ label: h, correct: false }))];
  }
  return { w: word.id, dir, prompt, promptKind, optKind, options: shuffle(options, rng) };
}

// Set 3: every miss from Sets 1–2 (same direction), then pinyin → 字 on
// cards answered right, up to n.
export function buildRematch(cards, sightResults, soundResults, n = CONFIG.QUESTIONS_PER_SET, rng = Math.random) {
  const items = [];
  for (const r of [...sightResults, ...soundResults]) {
    if (!r.ok && items.length < n) items.push({ w: r.w, dir: r.dir });
  }
  const missed = new Set(items.map(i => i.w));
  const clean = cards.filter(id => !missed.has(id));
  for (const id of shuffle(clean, rng)) if (items.length < n) items.push({ w: id, dir: 'p2h' });
  for (const id of shuffle(cards, rng)) {
    if (items.length >= n) break;
    if (!items.some(i => i.w === id && i.dir === 'p2h')) items.push({ w: id, dir: 'p2h' });
  }
  return shuffle(items, rng);
}
