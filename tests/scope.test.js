import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import * as P from '../shared/progress.js';
import { displayPinyin } from '../shared/decoys.js';
import * as S from '../scope/engine.js';

const stageFiles = JSON.parse(readFileSync(new URL('../data/stages.json', import.meta.url))).stages.filter(s => s.file);
const data = { byStage: {} };
const words = stageFiles.flatMap(s => {
  const deck = JSON.parse(readFileSync(new URL(`../data/${s.file}`, import.meta.url)));
  data.byStage[deck.stage] = deck.words.map(w => w.id);
  return deck.words.map(w => ({ ...w, stage: deck.stage }));
});
const byId = Object.fromEntries(words.map(w => [w.id, w]));
function seq(seed = 1) { let s = seed; return () => (s = (s * 16807) % 2147483647) / 2147483647; }
const norm = p => displayPinyin(p).toLowerCase().replace(/[\s']/g, '');

beforeEach(() => P.useStorage(null));

test('pool: unlocked stages, all, current only', () => {
  assert.equal(S.poolIds(data, 1).length, data.byStage[1].length);
  assert.equal(S.poolIds(data, 2).length, data.byStage[1].length + data.byStage[2].length);
  assert.equal(S.poolIds(data, 2, 'current').length, data.byStage[2].length);
  assert.equal(S.poolIds(data, 1, 'all').length, words.length);
});

test('field words: one target, same length, never two same-sound words', () => {
  const pool = words.filter(w => w.stage <= 4);
  for (const w of pool) {
    for (const seed of [1, 7]) {
      const field = S.fieldWords(w, pool, 8, seq(seed));
      assert.equal(field.length, 8, `${w.id}`);
      assert.equal(field.filter(f => f.isTarget).length, 1);
      assert.equal(new Set(field.map(f => f.hanzi)).size, 8, `${w.id} duplicate hanzi`);
      const sounds = field.filter(f => f.pinyin).map(f => norm(f.pinyin));
      assert.equal(new Set(sounds).size, sounds.length, `${w.id}: ${field.map(f => f.hanzi).join(' ')}`);
      const len = [...w.hanzi].length;
      const available = new Set(pool.filter(p => [...p.hanzi].length === len).map(p => norm(p.pinyin))).size;
      const sameLen = field.filter(f => [...f.hanzi].length === len).length;
      assert.ok(sameLen >= Math.min(6, available), `${w.id} only ${sameLen} same-length words (${available} exist)`);
    }
  }
});

test('他 never shares the field with 她 or 它', () => {
  for (let i = 1; i < 30; i++) {
    const f = S.fieldWords(byId.s01_ta_he, words, 6, seq(i)).map(x => x.hanzi);
    assert.ok(!f.includes('她') && !f.includes('它'), f.join());
  }
});

test('mission mix: 4 hard, 2 medium, 1 easy, 3 new when available', () => {
  const ids = words.map(w => w.id);
  const states = {};
  ids.forEach((id, i) => { if (i % 4) states[id] = { box: (i % 4), lastSeenDay: 19000, wrong: 0 }; });
  const picked = S.pickMission({ ids, currentIds: ids, states, today: 20000, rng: seq(3) });
  const count = b => picked.filter(id => (states[id]?.box || 0) === b).length;
  assert.equal(picked.length, 10);
  assert.deepEqual([count(1), count(2), count(3), count(0)], [4, 2, 1, 3]);
});

test('mission for a brand-new player is 10 new words', () => {
  const ids = data.byStage[1];
  const picked = S.pickMission({ ids, currentIds: ids, states: {}, today: 20000 });
  assert.equal(new Set(picked).size, 10);
});

test('blitz picker never repeats within 6 targets', () => {
  const ids = data.byStage[1];
  const next = S.blitzPicker({ ids, states: {}, rng: seq(11) });
  const seen = [];
  for (let i = 0; i < 200; i++) {
    const id = next();
    assert.ok(!seen.slice(-6).includes(id), `repeat at ${i}`);
    seen.push(id);
  }
});

test('mission points: speed curve, wrong-shot ladder, stray penalty', () => {
  assert.equal(S.missionTargetPoints({ ms: 2000 }), 100);
  assert.equal(S.missionTargetPoints({ ms: 6500 }), 80);
  assert.equal(S.missionTargetPoints({ ms: 12000 }), 60);
  assert.equal(S.missionTargetPoints({ wrong: 1, ms: 1000 }), 40);
  assert.equal(S.missionTargetPoints({ wrong: 2 }), 20);
  assert.equal(S.missionTargetPoints({ wrong: 3 }), 0);
  assert.equal(S.missionTargetPoints({ ms: 1000, strays: 2 }), 80);
  assert.equal(S.missionTargetPoints({ wrong: 2, strays: 5 }), 0);
});

test('blitz points: bonus and streak multiplier', () => {
  assert.equal(S.blitzHitPoints(1500, 1), 150);
  assert.equal(S.blitzHitPoints(9000, 1), 100);
  assert.equal(S.blitzHitPoints(5000, 1), 125);
  assert.equal(S.blitzHitPoints(1500, 3), 225);
  assert.equal(S.blitzHitPoints(1500, 6), 300);
  assert.equal(S.blitzHitPoints(1500, 10), 450);
  assert.equal(S.SCOPE.BLITZ_SECONDS, 90);
  assert.equal(S.blitzRank(23), 'S');
  assert.equal(S.blitzRank(22), 'A');
  assert.equal(S.blitzRank(6), 'D');
  assert.equal(S.blitzRank(5), 'F');
});

test('axes: accuracy, speed scaled by accuracy, streak, focus', () => {
  const t = [true, true, false, true, true, true, false, true, true, true].map(ok => ({ firstOk: ok, firstMs: ok ? 3000 : null }));
  const a = S.axes(t, 2, 'mission');
  assert.equal(a.accuracy, 80);
  assert.equal(a.speed, 80);
  assert.equal(a.longest, 3);
  assert.equal(a.streak, 30);
  assert.equal(a.focus, 70);
});

test('scope runs keep their own bests, separate from Triage', () => {
  P.recordRun({ mode: 'practice', score: 70, sight: 70, sound: 70, speed: 70, rematch: 70, durationSec: 300 });
  const r = P.recordScopeRun({ mode: 'blitz', score: 3450, rank: 'B', found: 20, accuracy: 80, speed: 70, streak: 50, focus: 85, durationSec: 120 });
  assert.equal(r.isBest, true);
  assert.equal(P.meta().bests.practice, 70);
  assert.equal(P.meta().bests['scope-blitz'], 3450);
  assert.equal(P.meta().lastRun.mode, 'practice');
  assert.equal(P.meta().lastScope.mode, 'blitz');
});

test('only counted scope misses send a word to Hard', () => {
  const base = { g: 'triage', idk: false, counted: true, t: Date.now() };
  P.logAttempt({ ...base, w: 'x', d: 'sight', ok: true, ms: 1000, run: 'r1' });
  P.logAttempt({ ...base, w: 'x', d: 'sound', ok: true, ms: 1000, run: 'r1' });
  assert.equal(P.state('x').box, 3);
  P.logAttempt({ w: 'x', g: 'scope', d: 'p2h', ok: false, ms: 900, run: 'b1', counted: false, t: Date.now() });
  assert.equal(P.state('x').box, 3, 'blitz miss (not counted) leaves the box alone');
  P.logAttempt({ w: 'x', g: 'scope', d: 'p2h', ok: false, ms: 900, run: 'm1', counted: true, t: Date.now() });
  assert.equal(P.state('x').box, 1, 'mission first-shot miss sends it to Hard');
});

test('axes: streak axis can use the game\'s own count (strays break it)', () => {
  const t = Array.from({ length: 10 }, () => ({ firstOk: true, firstMs: 2000 }));
  assert.equal(S.axes(t, 1, 'mission').longest, 10);
  const a = S.axes(t, 1, 'mission', 6);
  assert.equal(a.longest, 6);
  assert.equal(a.streak, 60);
});

test('best streak is kept across scope runs', () => {
  const run = { mode: 'mission', score: 80, accuracy: 80, speed: 80, streak: 50, focus: 100, durationSec: 60 };
  let r = P.recordScopeRun({ ...run, longest: 5 });
  assert.equal(r.streakBest, true);
  assert.equal(r.prevStreak, null);
  r = P.recordScopeRun({ ...run, longest: 4 });
  assert.equal(r.streakBest, false);
  r = P.recordScopeRun({ ...run, mode: 'blitz', longest: 9 });
  assert.equal(r.streakBest, true);
  assert.equal(r.prevStreak, 5);
  assert.equal(P.meta().bests['scope-streak'], 9);
});
