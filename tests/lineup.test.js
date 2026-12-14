import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import * as E from '../lineup/engine.js';

const read = p => JSON.parse(readFileSync(new URL(`../data/${p}`, import.meta.url)));
const data = read('lineup.json');
const words = {};
for (const s of read('stages.json').stages.filter(s => s.file)) {
  for (const w of read(s.file).words) words[w.id] = { ...w, stage: s.stage };
}
function seq(seed = 1) { let s = seed; return () => (s = (s * 16807) % 2147483647) / 2147483647; }
const ctxAll = E.prepare(data, words);
const PATTERNS = data.patterns.map(p => p.id);

test('every id in lineup.json is a real word', () => {
  const ids = [
    ...data.people.map(p => p.id),
    ...data.verbPhrases.flatMap(v => [v.verb, v.object].filter(Boolean)),
    ...data.times.flatMap(t => t.tiles), ...data.places.flatMap(p => p.tiles),
  ];
  for (const id of ids) assert.ok(words[id], id);
});

test('all patterns can be built from stages 1-4', () => {
  for (const p of PATTERNS) assert.ok(E.patternPossible(ctxAll, p), p);
});

test('sentences: roles in order, tiles match parts, English reads right', () => {
  const rng = seq(5);
  for (const p of PATTERNS) {
    for (let i = 0; i < 200; i++) {
      const s = E.buildSentence(ctxAll, p, rng);
      assert.ok(s, p);
      const pat = data.patterns.find(x => x.id === p);
      assert.deepEqual(s.roles, pat.roles.filter(r => r !== 'what' || s.parts.vp.object), `${p} roles`);
      assert.ok(s.tiles.length >= 3, `${p}: ${s.hanzi}`);
      const en = E.englishText(s);
      assert.match(en, /^[A-Z].*[.?]$/, en);
      assert.ok(!/\s\s|undefined|null/.test(en), en);
      assert.equal(new Set(s.tiles.map(t => t.hanzi)).size, s.tiles.length, `duplicate tile ${s.hanzi}`);
      if (p === 'question') assert.ok(s.parts.who.q && s.hanzi.endsWith('吗？'));
      if (p === 'done') assert.ok(s.parts.time.tense === 'past' && s.hanzi.endsWith('了。'));
      if (p === 'where') assert.ok(!s.parts.vp.flags.includes('motion'));
      if (['when', 'done', 'want', 'where'].includes(p)) assert.ok(!s.parts.vp.flags.includes('stative'), `${p} ${s.hanzi}`);
      if (s.parts.adv === 'not') assert.ok(!s.parts.vp.flags.includes('nobu'), s.hanzi);
      if (s.parts.adv === 'all') assert.ok(s.parts.who.plural, s.hanzi);
      if (s.parts.vp.flags.includes('motion')) {
        assert.ok(['want', 'when', 'done'].includes(p), `trip in ${p}: ${s.hanzi}`);
        assert.ok(!s.parts.time || s.parts.time.tense !== 'habit', `habit trip: ${s.hanzi}`);
      }
    }
  }
});

test('English examples', () => {
  const ctx = ctxAll;
  const mk = (pattern, who, vp, extra = {}) => {
    const s = { pattern, parts: { pattern, who: data.people.find(p => p.id === who), vp: data.verbPhrases.find(v => v.id === vp), ...extra } };
    return E.englishChunks(s).map(c => c.text).join(' ');
  };
  const t = id => data.times.find(x => x.tiles[0] === id);
  assert.equal(mk('basic', 's02_gege', 'vp_da_lanqiu'), 'My older brother plays basketball.');
  assert.equal(mk('basic', 's01_wo', 'vp_he_cha'), 'I drink tea.');
  assert.equal(mk('question', 's01_ni', 'vp_xihuan_zuqiu'), 'Do you like soccer?');
  assert.equal(mk('question', 's02_baba', 'vp_you_dianshi'), 'Does Dad have a TV?');
  assert.equal(mk('when', 's01_wo', 'vp_kan_dianying', { time: t('s03_mingtian') }), 'I will watch a movie tomorrow.');
  assert.equal(mk('when', 's02_mama', 'vp_he_kafei', { time: t('s03_jintian') }), 'Mom is drinking coffee today.');
  assert.equal(mk('when', 's01_women', 'vp_paobu', { time: t('s03_zaoshang') }), 'We go running in the morning.');
  assert.equal(mk('want', 's02_mama', 'vp_he_cha'), 'Mom would like to drink tea.');
  assert.equal(mk('notalso', 's01_ta_he', 'vp_he_kafei', { adv: 'not' }), "He doesn't drink coffee.");
  assert.equal(mk('notalso', 's01_tamen', 'vp_xihuan_yinyue', { adv: 'all' }), 'They all like music.');
  assert.equal(mk('notalso', 's02_jiejie', 'vp_ting_yinyue', { adv: 'also' }), 'My older sister also listens to music.');
  assert.equal(mk('done', 's01_wo', 'vp_kan_dianying', { time: t('s03_zuotian') }), 'I watched a movie yesterday.');
  assert.equal(mk('where', 's01_wo', 'vp_kan_dianshi', { time: t('s03_jintian'), place: data.places[0] }), 'I am watching TV at home today.');
  void ctx;
});

test('splitVp separates the object for colouring', () => {
  const v = id => data.verbPhrases.find(x => x.id === id);
  assert.deepEqual(E.splitVp(v('vp_ting_yinyue')), { obj: 'to music', verb: { base: 'listen', s: 'listens', past: 'listened', ing: 'listening' } });
  assert.equal(E.splitVp(v('vp_hui_jia')).obj, 'home');
  assert.equal(E.splitVp(v('vp_youyong')).obj, '');
});

test('decoys: same role, never a needed tile, only seen words', () => {
  const rng = seq(9);
  for (const p of PATTERNS) {
    for (let i = 0; i < 60; i++) {
      const s = E.buildSentence(ctxAll, p, rng);
      for (const t of s.tiles) {
        const ds = E.decoyTiles(ctxAll, s, t.role, rng);
        for (const d of ds) {
          assert.ok(d.decoy && d.role === t.role);
          assert.ok(!s.tiles.some(x => x.hanzi === d.hanzi), `${s.hanzi}: decoy ${d.hanzi}`);
        }
      }
    }
  }
  // 早上 and 上午 both mean "morning": 上午 is never a time tile
  assert.ok(!data.times.some(t => t.tiles.includes('s03_shangwu')));
});

test('draft: every deal has a fitting tile unless it is a brick, bricks need a reroll', () => {
  const rng = seq(21);
  let bricks = 0;
  for (let n = 0; n < 300; n++) {
    const s = E.buildSentence(ctxAll, E.pickPatterns(PATTERNS, {}, 1, rng)[0], rng);
    const d = E.newDraft(s);
    while (d.slots.some(x => !x)) {
      const offer = E.deal(ctxAll, d, rng);
      assert.equal(offer.length, 3, s.hanzi);
      assert.equal(new Set(offer.map(t => t.hanzi)).size, 3);
      const fitting = offer.filter(t => !t.decoy);
      if (!fitting.length) {
        bricks++;
        assert.equal(d.rerollLeft, 1, 'brick only while the reroll is unused');
        const again = E.reroll(ctxAll, d, rng);
        assert.ok(again.some(t => !t.decoy), 'a reroll always brings a fitting tile');
      }
      const take = d.offer.find(t => !t.decoy);
      E.place(d, take, d.slots.indexOf(null));
    }
  }
  assert.ok(bricks > 5, `bricks happen sometimes (${bricks})`);
});

test('grading with labels: wrong player vs turnover', () => {
  const s = E.buildSentence(ctxAll, 'basic', seq(3));
  const [who, does, what] = s.tiles;
  assert.equal(E.gradeLabeled(s, [who, does, what]).correct, 3);
  const swapped = E.gradeLabeled(s, [who, what, does]);
  assert.equal(swapped.correct, 1);
  assert.equal(swapped.turnovers, 2);
  assert.deepEqual(swapped.calls.sort(), ['does', 'what']);
  const decoy = E.decoyTiles(ctxAll, s, 'who', seq(4))[0];
  const g = E.gradeLabeled(s, [decoy, does, what]);
  assert.equal(g.wrong, 1);
  assert.equal(g.correct, 2);
  assert.equal(g.realPlaced, 2);
});

test('free order: WHEN may open the sentence; fewest tiles marked out of place', () => {
  let s;
  const rng = seq(8);
  do { s = E.buildSentence(ctxAll, 'when', rng); } while (s.tiles.length !== 4);
  const [who, when, does, what] = s.tiles;
  assert.equal(E.gradeFree(s, [who, when, does, what]).correct, 4);
  assert.equal(E.gradeFree(s, [when, who, does, what]).correct, 4, '昨天我… is fine too');
  const late = E.gradeFree(s, [who, does, what, when]);   // 我看电影昨天
  assert.equal(late.correct, 3);
  assert.deepEqual(late.calls, ['when']);
});

test('scores, record and season axes', () => {
  assert.equal(E.lineupScore({ correct: 3, total: 3 }), 100);
  assert.equal(E.lineupScore({ correct: 2, total: 4 }, 1), 45);
  assert.equal(E.record(100).text, '82-0');
  assert.equal(E.record(85).text, '70-12');
  const ax = E.seasonAxes([
    { score: 100, correct: 3, total: 3, realPlaced: 3, swaps: 0, peeks: 0, ms: 20000 },
    { score: 50, correct: 2, total: 4, realPlaced: 3, swaps: 1, peeks: 0, ms: 40000 },
  ]);
  assert.equal(ax.score, 75);
  assert.equal(ax.order, 83);
  assert.equal(ax.words, 86);
  assert.equal(ax.clean, 85);
  assert.equal(ax.pace, Math.round(100 * 0.75 * 0.75));
});

test('pattern boxes: foul → Hard, two clean seasons → up one', () => {
  let st = E.patternAfter(undefined, true, 'a');
  assert.equal(st.box, 2);
  st = E.patternAfter(st, true, 'a');
  assert.equal(st.box, 2, 'same season counts once');
  st = E.patternAfter(st, true, 'b');
  assert.equal(st.box, 2);
  st = E.patternAfter(st, true, 'c');
  assert.equal(st.box, 3);
  st = E.patternAfter(st, false, 'd');
  assert.equal(st.box, 1);
});

test('pickPatterns: weighted to Hard, max twice each', () => {
  const rng = seq(2);
  const hard = { when: { box: 1 }, basic: { box: 3 } };
  let whenCount = 0;
  for (let i = 0; i < 200; i++) {
    const p = E.pickPatterns(['basic', 'when', 'want'], hard, 5, rng);
    for (const id of new Set(p)) assert.ok(p.filter(x => x === id).length <= 2);
    whenCount += p.filter(x => x === 'when').length;
  }
  assert.ok(whenCount > 300, `Hard pattern picked often (${whenCount}/1000)`);
});

test('unlock: Stage 4 and enough people and pairs seen', () => {
  const stage1 = new Set(Object.values(words).filter(w => w.stage <= 1).map(w => w.id));
  const early = E.prepare(data, words, { seen: id => stage1.has(id) });
  assert.equal(E.unlockStatus(1, early).ok, false);
  assert.equal(E.unlockStatus(4, ctxAll).ok, true);
  assert.equal(E.unlockStatus(3, ctxAll).ok, false, 'stage 4 required');
  const none = E.prepare(data, words, { seen: () => false });
  assert.equal(E.unlockStatus(4, none).ok, false, 'must have seen the words');
});

test('levels unlock after two A seasons in the level before', () => {
  assert.equal(E.levelUnlocked(data.levels, 'rookie', {}), true);
  assert.equal(E.levelUnlocked(data.levels, 'starter', { rookie: { good: 1 } }), false);
  assert.equal(E.levelUnlocked(data.levels, 'starter', { rookie: { good: 2 } }), true);
});

test('Lineup progress survives a backup and restore', async () => {
  const P = await import('../shared/progress.js');
  const { encode, decode } = await import('../shared/backup.js');
  P.useStorage(null);
  const patterns = { basic: { box: 3, clean: 0, t: 5 }, question: { box: 1, clean: 0, t: 6 } };
  const r = P.recordLineupRun({ level: 'rookie', score: 88, rank: 'A', order: 90, words: 95, clean: 85, pace: 70, durationSec: 200 }, patterns);
  assert.equal(r.isBest, true);
  assert.deepEqual(P.lineupState().history.rookie, { seasons: 1, good: 1, best: 88 });
  const code = await encode(P.snapshot());
  P.useStorage(null);
  assert.deepEqual(P.lineupState().patterns, {});
  P.restore(await decode(code));
  assert.deepEqual(P.lineupState().patterns, patterns);
  assert.equal(P.lineupState().history.rookie.good, 1);
  assert.equal(P.meta().bests['lineup-rookie'], 88);
});
