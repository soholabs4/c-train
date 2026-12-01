import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import * as P from '../shared/progress.js';
import { toneVariants, setTone, syllableTone, displayPinyin, meaningDecoys, hanziDecoys, meaningsClash } from '../shared/decoys.js';
import { encode, decode, extractCode, crc32 } from '../shared/backup.js';
import * as E from '../triage/engine.js';

const stageFiles = JSON.parse(readFileSync(new URL('../data/stages.json', import.meta.url))).stages.filter(s => s.file).map(s => s.file);
const SLOTS = ['subject', 'object', 'verb', 'modal', 'time', 'place', 'preposition', 'adverb', 'adjective', 'number', 'measure', 'determiner', 'question', 'particle', 'connector', 'phrase'];
const words = stageFiles.flatMap(f => {
  const deck = JSON.parse(readFileSync(new URL(`../data/${f}`, import.meta.url)));
  return deck.words.map(w => ({ ...w, stage: deck.stage }));
});
const byId = Object.fromEntries(words.map(w => [w.id, w]));

function seq(seed = 1) { let s = seed; return () => (s = (s * 16807) % 2147483647) / 2147483647; }

beforeEach(() => P.useStorage(null)); // fresh in-memory storage

let clock = Date.UTC(2026, 10, 1, 15);
const DAY = 86400000;
function answer(w, d, ok, ms, run, opts = {}) {
  P.logAttempt({ w, g: 'triage', d, ok, idk: false, ms, run, set: d === 'sight' ? 1 : 2, counted: true, t: clock, ...opts });
}
function triageRun(w, sight, sound) {
  const run = `r${clock}`;
  answer(w, 'sight', sight[0], sight[1], run);
  if (sound) answer(w, 'sound', sound[0], sound[1], run);
  clock += DAY;
}

// ---------------------------------------------------------------- data

test('word data: unique ids, required fields, valid pinyin', () => {
  const ids = new Set();
  for (const w of words) {
    assert.ok(!ids.has(w.id), `duplicate id ${w.id}`);
    ids.add(w.id);
    for (const k of ['hanzi', 'pinyin', 'english', 'phrase', 'phrase_english']) assert.ok(w[k], `${w.id} missing ${k}`);
    assert.ok(Array.isArray(w.slots) && w.slots.length, `${w.id} missing slots`);
    for (const s of w.slots) assert.ok(SLOTS.includes(s), `${w.id} unknown slot ${s}`);
    assert.ok(!(w.lookalikes || []).includes(w.hanzi), `${w.id} lists itself as a lookalike`);
    const syllables = w.pinyin.split(/[| ]/);
    assert.equal(syllables.length, [...w.hanzi].length, `${w.id}: ${syllables.length} syllables for ${w.hanzi}`);
  }
});

test('every word gets 3 tone decoys and 3 meaning decoys', () => {
  for (const w of words) {
    const tv = toneVariants(w.pinyin, 3, seq(3));
    assert.equal(tv.length, 3, `${w.id} tone variants: ${tv}`);
    assert.ok(!tv.includes(displayPinyin(w.pinyin)));
    const md = meaningDecoys(w, words, 3, seq(5));
    assert.equal(md.length, 3, `${w.id} meaning decoys`);
    for (const d of md) assert.ok(!meaningsClash(d.english, w.english), `${w.id} vs ${d.id}`);
  }
});

// ---------------------------------------------------------------- tones

test('setTone follows placement rules and keeps case', () => {
  assert.equal(setTone('hao', 3), 'hǎo');
  assert.equal(setTone('xie', 4), 'xiè');
  assert.equal(setTone('dou', 1), 'dōu');
  assert.equal(setTone('gui', 4), 'guì');
  assert.equal(setTone('liu', 2), 'liú');
  assert.equal(setTone('nü', 3), 'nǚ');
  assert.equal(setTone('Zhōng', 4), 'Zhòng');
  assert.equal(setTone("'ér", 4), "'èr");
  assert.equal(syllableTone('men'), 0);
});

test('tone variants change tones only', () => {
  const v = toneVariants('Zhōng|guó', 3, seq(7));
  assert.equal(v.length, 3);
  const plain = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '');
  for (const x of v) {
    assert.equal(plain(x), 'Zhongguo');
    assert.notEqual(x, 'Zhōngguó');
  }
  assert.deepEqual(toneVariants('bú kè|qi', 3, seq(2)).every(x => x.includes(' ')), true);
});

test('pinyin → 字 never offers a same-sound decoy (他/她/它)', () => {
  for (let i = 1; i < 20; i++) {
    const d = hanziDecoys(byId.s01_ta_he, words, 3, seq(i));
    assert.ok(!d.includes('她') && !d.includes('它'), d.join());
    assert.equal(d.length, 3);
  }
});

test('meaning decoys exclude overlapping glosses (二 vs 两)', () => {
  for (let i = 1; i < 20; i++) {
    const d = meaningDecoys(byId.s02_er, words, 3, seq(i)).map(w => w.id);
    assert.ok(!d.includes('s02_liang'));
  }
});

// ---------------------------------------------------------------- box rules

test('placement: fast right on both → Easy; slow → Medium; tone miss → Medium; meaning miss → Hard', () => {
  triageRun('a', [true, 1500], [true, 2000]);
  triageRun('b', [true, 4500], [true, 2000]);
  triageRun('c', [true, 1500], [false, 2000]);
  triageRun('d', [false, 3000], [true, 2000]);
  assert.equal(P.state('a').box, 3);
  assert.equal(P.state('b').box, 2);
  assert.equal(P.state('c').box, 2);
  assert.equal(P.state('d').box, 1);
});

test('"I don\'t know" is a miss', () => {
  const run = 'r1';
  P.logAttempt({ w: 'x', g: 'triage', d: 'sight', ok: false, idk: true, ms: 900, run, counted: true, t: clock });
  assert.equal(P.state('x').box, 1);
});

test('leaving Hard needs correct Sight in 2 separate runs in a row', () => {
  triageRun('w', [false, 3000], [false, 3000]);
  assert.equal(P.state('w').box, 1);
  triageRun('w', [true, 1000], [true, 1000]);
  assert.equal(P.state('w').box, 1, 'one good run is not enough');
  triageRun('w', [false, 1000], [true, 1000]);
  assert.equal(P.state('w').box, 1);
  triageRun('w', [true, 1000], [true, 1000]);
  assert.equal(P.state('w').box, 1, 'streak was reset');
  triageRun('w', [true, 1000], [true, 1000]);
  assert.equal(P.state('w').box, 3, 'two in a row → leaves Hard');
});

test('Easy word answered slowly drops to Medium; wrong drops to Hard', () => {
  triageRun('e', [true, 1000], [true, 1000]);
  triageRun('e', [true, 5000], [true, 1000]);
  assert.equal(P.state('e').box, 2);
  triageRun('e', [false, 1000], [true, 1000]);
  assert.equal(P.state('e').box, 1);
});

test('a miss in another game sends a word to Hard', () => {
  triageRun('g', [true, 1000], [true, 1000]);
  P.logAttempt({ w: 'g', g: 'runner', d: 'en2han', ok: false, ms: 900, run: 'rr', counted: true, t: clock });
  assert.equal(P.state('g').box, 1);
});

test('rematch answers do not move boxes', () => {
  triageRun('m', [false, 1000], [false, 1000]);
  P.logAttempt({ w: 'm', g: 'triage', d: 'sight', ok: true, ms: 800, run: 'rx', counted: false, t: clock });
  P.logAttempt({ w: 'm', g: 'triage', d: 'sight', ok: true, ms: 800, run: 'ry', counted: false, t: clock });
  assert.equal(P.state('m').box, 1);
  assert.equal(P.state('m').hardStreak, 0);
});

test('due rules: Hard always, Medium after 2 days, Easy after 7', () => {
  const today = 20000;
  assert.equal(P.isDue({ box: 1, lastSeenDay: today }, today), true);
  assert.equal(P.isDue({ box: 2, lastSeenDay: today - 1 }, today), false);
  assert.equal(P.isDue({ box: 2, lastSeenDay: today - 2 }, today), true);
  assert.equal(P.isDue({ box: 3, lastSeenDay: today - 6 }, today), false);
  assert.equal(P.isDue({ box: 3, lastSeenDay: today - 7 }, today), true);
});

// ---------------------------------------------------------------- engine

test('points: speed curve, idk beats a blind guess', () => {
  assert.equal(E.points(true, false, 1500), 100);
  assert.equal(E.points(true, false, 5000), 80);
  assert.equal(E.points(true, false, 9000), 60);
  assert.equal(E.points(true, false, null), 60);
  assert.equal(E.points(false, true, 500), 20);
  assert.equal(E.points(false, false, 500), 0);
  const blindGuess = 0.25 * 65;
  assert.ok(E.points(false, true, 0) > blindGuess);
});

test('placement picks unseen words from the current stage first', () => {
  const ids = words.map(w => w.id);
  const cur = ids.filter(id => id.startsWith('s02'));
  const picked = E.pickCards({ mode: 'placement', ids, currentIds: cur, states: {}, today: 20000 });
  assert.equal(picked.length, 10);
  assert.deepEqual(picked, cur.slice(0, 10));
});

test('practice mix: 5 hard, 3 medium, 2 easy when available', () => {
  const ids = words.map(w => w.id);
  const states = {};
  ids.forEach((id, i) => { states[id] = { box: (i % 3) + 1, lastSeenDay: 19000, wrong: 0 }; });
  const picked = E.pickCards({ mode: 'practice', ids, currentIds: [], states, today: 20000 });
  const count = b => picked.filter(id => states[id].box === b).length;
  assert.equal(picked.length, 10);
  assert.deepEqual([count(1), count(2), count(3)], [5, 3, 2]);
});

test('rematch: misses first, then pinyin → 字, capped at 10', () => {
  const cards = words.slice(0, 10).map(w => w.id);
  const sight = cards.map((w, i) => ({ w, dir: 'sight', ok: i >= 3 }));
  const sound = cards.map((w, i) => ({ w, dir: 'sound', ok: i !== 5 }));
  const items = E.buildRematch(cards, sight, sound, 10, seq(4));
  assert.equal(items.length, 10);
  assert.equal(items.filter(i => i.dir === 'sight').length, 3);
  assert.equal(items.filter(i => i.dir === 'sound').length, 1);
  assert.equal(items.filter(i => i.dir === 'p2h').length, 6);
});

test('questions always contain exactly one correct option', () => {
  for (const w of words) for (const dir of ['sight', 'sound', 'p2h']) {
    const q = E.buildQuestion(w, dir, words, seq(9));
    assert.equal(q.options.filter(o => o.correct).length, 1);
    assert.equal(new Set(q.options.map(o => o.label)).size, q.options.length, `${w.id} ${dir} duplicate options`);
    assert.ok(q.options.length === 4, `${w.id} ${dir} has ${q.options.length} options`);
  }
});

// ---------------------------------------------------------------- backup

test('backup code round trip restores identical boxes', async () => {
  triageRun('s01_wo', [true, 1000], [true, 1000]);
  triageRun('s01_ni', [false, 3000], [true, 1000]);
  triageRun('s02_liang', [true, 4000], [false, 1000]);
  P.saveSettings({ stage: 2 });
  P.recordRun({ mode: 'placement', score: 77, sight: 80, sound: 70, speed: 60, rematch: 90, durationSec: 300 });
  const before = Object.fromEntries(['s01_wo', 's01_ni', 's02_liang'].map(id => [id, P.state(id)]));
  const code = await encode(P.snapshot());
  assert.match(code, /^CT1\.[A-Za-z0-9_-]+\.[0-9a-f]{8}$/);

  P.useStorage(null); // "cleared Safari data"
  assert.equal(P.state('s01_wo').box, 0);
  P.restore(await decode(`Hi Dad\n— backup code (don't edit) —\n${code}\n`));
  for (const [id, st] of Object.entries(before)) {
    assert.equal(P.state(id).box, st.box, id);
    assert.equal(P.state(id).hardStreak, st.hardStreak, id);
  }
  assert.equal(P.settings().stage, 2);
  assert.equal(P.meta().bests.placement, 77);

  // play continues correctly on top of the restored baseline
  triageRun('s01_ni', [true, 1000], [true, 1000]);
  triageRun('s01_ni', [true, 1000], [true, 1000]);
  assert.equal(P.state('s01_ni').box, 3);
});

test('decode tolerates email line wrapping and quote markers', async () => {
  triageRun('s01_wo', [true, 1000], [true, 1000]);
  const code = await encode(P.snapshot());
  const wrapped = '> ' + code.match(/.{1,20}/g).join('\n> ');
  const snap = await decode(wrapped);
  assert.ok(snap.words.s01_wo);
});

test('decode rejects a truncated code', async () => {
  const code = await encode(P.snapshot());
  const [, data, crc] = code.split('.');
  await assert.rejects(decode(`CT1.${data.slice(0, -3)}.${crc}`), /incomplete|changed/);
  assert.equal(extractCode('no code here'), null);
  assert.equal(crc32('abc'), '352441c2');
});

test('restoring an old backup never overwrites newer progress', async () => {
  triageRun('s01_wo', [false, 1000], [false, 1000]);
  const old = P.snapshot();
  triageRun('s01_wo', [true, 1000], [true, 1000]);
  triageRun('s01_wo', [true, 1000], [true, 1000]);
  assert.equal(P.state('s01_wo').box, 3);
  P.restore(old);
  assert.equal(P.state('s01_wo').box, 3);
});

test('compaction keeps every box the same', () => {
  for (const w of words.slice(0, 20)) triageRun(w.id, [w.id.length % 2 === 0, 1500], [true, 2500]);
  const before = Object.fromEntries(Object.entries(P.states()).map(([k, v]) => [k, v.box]));
  P.compact();
  assert.equal(P.attempts().length, 0);
  const after = Object.fromEntries(Object.entries(P.states()).map(([k, v]) => [k, v.box]));
  assert.deepEqual(after, before);
});

test('backup size stays small (~1 KB per 100 words)', async () => {
  for (const w of words) triageRun(w.id, [true, 1500], [true, 2500]);
  const code = await encode(P.snapshot());
  const perHundred = code.length / words.length * 100;
  assert.ok(perHundred < 1500, `${Math.round(perHundred)} chars per 100 words`);
});

test('device name: shown in label, survives a restore, never overwrites a named phone', async () => {
  P.setDeviceName("  Leo's   iPhone  ");
  assert.equal(P.settings().deviceName, "Leo's iPhone");
  assert.equal(P.deviceLabel(), `Leo's iPhone (${P.settings().deviceId})`);
  triageRun('s01_wo', [true, 1000], [true, 1000]);
  const code = await encode(P.snapshot());

  P.useStorage(null); // cleared phone: name comes back from the backup
  P.restore(await decode(code));
  assert.equal(P.settings().deviceName, "Leo's iPhone");

  P.useStorage(null); // a named test device keeps its own name
  P.setDeviceName('Dad test');
  P.restore(await decode(code));
  assert.equal(P.settings().deviceName, 'Dad test');
  assert.equal(P.setDeviceName('x'.repeat(50)).deviceName.length, P.DEVICE_NAME_MAX);
});

test('every stage has enough subjects, verbs and objects for 3-slot lineups by stage 3', () => {
  const upTo = n => words.filter(w => w.stage <= n);
  const count = (list, slot) => list.filter(w => w.slots.includes(slot)).length;
  const s3 = upTo(3);
  assert.ok(count(s3, 'subject') >= 4 && count(s3, 'verb') >= 6 && count(s3, 'object') >= 10,
    `stage 3: ${count(s3, 'subject')} subjects, ${count(s3, 'verb')} verbs, ${count(s3, 'object')} objects`);
});

test('no duplicate hanzi across stages', () => {
  const seen = new Map();
  for (const w of words) {
    assert.ok(!seen.has(w.hanzi), `${w.hanzi} in both ${seen.get(w.hanzi)} and ${w.id}`);
    seen.set(w.hanzi, w.id);
  }
});
