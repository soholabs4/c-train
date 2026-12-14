// Mandarin Lineup rules that don't touch the screen: building sentences from
// the checked parts in data/lineup.json, writing their English, dealing draft
// picks, grading, scoring and pattern boxes. Unit-tested in Node
// (tests/lineup.test.js). Design: scratchpad/design-mandarin-lineup.md

import { shuffle, displayPinyin } from '../shared/decoys.js';
import { rankFor } from '../shared/backup.js';

export const LINEUP = {
  LINEUPS_PER_SEASON: 5,
  PICK_SIZE: 3,
  BRICK_CHANCE: 1 / 6,     // only while the Tile Reroll is unused
  PEEK_COST: 5,
  SWAP_COST: 15, PEEK_CLEAN_COST: 15, // Clean axis
  PACE_FULL_S: 20, PACE_ZERO_S: 60,
  LEVEL_UP_SCORE: 80, LEVEL_UP_SEASONS: 2,
  UNLOCK_STAGE: 4, UNLOCK_PEOPLE: 6, UNLOCK_PAIRS: 10,
  RECENT_AVOID: 8,         // verb phrases not reused within this many lineups
};

export { rankFor };

// Court positions (basketball flavour) and plain-English role labels
export const POSITION = { who: 'PG', when: 'SG', want: 'SG', adv: 'SG', where: 'SF', does: 'PF', what: 'C', end: '6TH' };
export const ROLE_LABEL = { who: 'WHO', when: 'WHEN', want: 'WANT', adv: 'NOT·ALSO', where: 'WHERE', does: 'DOES', what: 'WHAT', end: 'END' };

const pick = (arr, rng) => arr[Math.floor(rng() * arr.length)];

// ------------------------------------------------------------------ parts

// Filters the parts to words he has seen. `words` = { id: word }, `seen(id)`
// and `hard(id)` come from shared progress.
export function prepare(data, words, { seen = () => true, hard = () => false } = {}) {
  const ok = ids => ids.every(id => words[id] && seen(id));
  const people = data.people.filter(p => ok([p.id]));
  const vps = data.verbPhrases.filter(v => ok([v.verb, ...(v.object ? [v.object] : [])]));
  const times = data.times.filter(t => ok(t.tiles));
  const places = data.places.filter(p => ok(p.tiles));
  const x = data.extras;
  const has = id => ok([id]);
  return {
    data, words, seen, hard, people, vps, times, places,
    extras: {
      want: has(x.want.id) ? x.want : null,
      not: has(x.not.id) ? x.not : null,
      also: has(x.also.id) ? x.also : null,
      all: has(x.all.id) ? x.all : null,
      ma: has(x.ma.id) ? x.ma : null,
      le: has(x.le.id) ? x.le : null,
      decoys: Object.fromEntries(Object.entries(x.decoys).map(([k, ids]) => [k, ids.filter(has)])),
    },
  };
}

export function unlockStatus(stage, ctx) {
  const pairs = ctx.vps.filter(v => v.object).length;
  const people = ctx.people.length;
  const L = LINEUP;
  return {
    ok: stage >= L.UNLOCK_STAGE && people >= L.UNLOCK_PEOPLE && pairs >= L.UNLOCK_PAIRS,
    stage, people, pairs,
    needStage: L.UNLOCK_STAGE, needPeople: L.UNLOCK_PEOPLE, needPairs: L.UNLOCK_PAIRS,
  };
}

// ------------------------------------------------------------------ English

// "listen to music" / "listens to music" → verb part + object part, so the
// English can be coloured by position.
export function splitVp(vp) {
  const forms = ['base', 's', 'past', 'ing'].map(k => vp.en[k].split(' '));
  if (!vp.object) return { obj: '', verb: Object.fromEntries(['base', 's', 'past', 'ing'].map((k, i) => [k, forms[i].join(' ')])) };
  let n = 0;
  while (forms.every(f => f.length - n > 1 && f[f.length - 1 - n] === forms[0][forms[0].length - 1 - n])) n++;
  const obj = forms[0].slice(-n).join(' ');
  const verb = Object.fromEntries(['base', 's', 'past', 'ing'].map((k, i) => [k, forms[i].slice(0, forms[i].length - n).join(' ')]));
  return { obj, verb };
}

const third = p => p.person === 3 && !p.plural;
const beFor = p => (p.person === 1 && !p.plural ? 'am' : third(p) ? 'is' : 'are');

function tensed(verb, who, tense) {
  if (tense === 'future') return `will ${verb.base}`;
  if (tense === 'now') return `${beFor(who)} ${verb.ing}`;
  if (tense === 'past') return verb.past;
  return third(who) ? verb.s : verb.base;
}

// Returns [{ text, role }] chunks; the last chunk carries the full stop or "?".
export function englishChunks(s) {
  const { pattern, who, vp, time, place, adv } = s.parts;
  const { obj, verb } = splitVp(vp);
  const out = [];
  const add = (text, role) => { if (text) out.push({ text, role }); };
  const objRole = 'what';
  switch (pattern) {
    case 'basic':
      add(who.en, 'who'); add(tensed(verb, who, 'habit'), 'does'); add(obj, objRole);
      break;
    case 'question':
      add(third(who) ? 'Does' : 'Do', 'does'); add(who.en, 'who'); add(verb.base, 'does'); add(obj, objRole);
      break;
    case 'when':
      add(who.en, 'who'); add(tensed(verb, who, time.tense), 'does'); add(obj, objRole); add(time.en, 'when');
      break;
    case 'want':
      add(who.en, 'who'); add('would like to', 'want'); add(verb.base, 'does'); add(obj, objRole);
      break;
    case 'notalso':
      add(who.en, 'who');
      if (adv === 'not') { add(third(who) ? "doesn't" : "don't", 'adv'); add(verb.base, 'does'); }
      else if (adv === 'also') { add('also', 'adv'); add(tensed(verb, who, 'habit'), 'does'); }
      else { add('all', 'adv'); add(verb.base, 'does'); }
      add(obj, objRole);
      break;
    case 'done':
      add(who.en, 'who'); add(verb.past, 'does'); add(obj, objRole); add(time.en, 'when');
      break;
    case 'where':
      add(who.en, 'who'); add(tensed(verb, who, time.tense), 'does'); add(obj, objRole); add(place.en, 'where'); add(time.en, 'when');
      break;
    default: throw new Error(`unknown pattern ${pattern}`);
  }
  // capitalise the first word ("you" → "You"), end with . or ?
  out[0] = { ...out[0], text: out[0].text[0].toUpperCase() + out[0].text.slice(1) };
  const last = out[out.length - 1];
  out[out.length - 1] = { ...last, text: last.text + (pattern === 'question' ? '?' : '.') };
  return out;
}

export const englishText = s => s.english.map(c => c.text).join(' ');

// ------------------------------------------------------------------ sentences

const TENSES = { when: ['future', 'now', 'habit'], done: ['past'], where: ['future', 'now', 'habit'] };

// Which verb phrases / people fit a pattern (see design §6.3).
function fits(pattern, vp, who) {
  const f = new Set(vp.flags);
  if (vp.object && vp.object === who.id) return false;           // 老师问老师
  // trips (去 / 回) only read naturally as plans or past events
  if (f.has('motion') && !['want', 'when', 'done'].includes(pattern)) return false;
  switch (pattern) {
    case 'basic': return !!vp.object;
    case 'question': return !!vp.object && who.q;
    case 'when': case 'done': case 'want': return !f.has('stative');
    case 'where': return !f.has('stative') && !f.has('motion');
    case 'notalso': return true;
    default: return false;
  }
}

function makeTile(ctx, ids, role) {
  const hanzi = ids.map(id => ctx.words[id].hanzi).join('');
  return { key: `${role}:${ids.join('+')}`, role, ids, hanzi, decoy: false };
}

export function patternPossible(ctx, pattern) {
  const p = pattern;
  if (p === 'question' && !ctx.extras.ma) return false;
  if (p === 'done' && (!ctx.extras.le || !ctx.times.some(t => t.tense === 'past'))) return false;
  if (p === 'want' && !ctx.extras.want) return false;
  if (p === 'notalso' && !(ctx.extras.not || ctx.extras.also)) return false;
  if ((p === 'when') && !ctx.times.some(t => TENSES.when.includes(t.tense))) return false;
  if (p === 'where' && (!ctx.places.length || !ctx.times.some(t => TENSES.where.includes(t.tense)))) return false;
  return ctx.people.some(w => ctx.vps.some(v => fits(p, v, w)));
}

// Builds one sentence for a pattern. Returns null if the parts can't make one.
// avoid: verb-phrase ids used recently.
export function buildSentence(ctx, patternId, rng = Math.random, { avoid = [] } = {}) {
  const pat = ctx.data.patterns.find(p => p.id === patternId);
  if (!pat || !patternPossible(ctx, patternId)) return null;
  const hardIn = ids => ids.some(id => ctx.hard(id));
  const vpIds = v => [v.verb, ...(v.object ? [v.object] : [])];

  // verb phrase first: Hard words twice as likely, recent ones avoided
  let vps = ctx.vps.filter(v => ctx.people.some(w => fits(patternId, v, w)));
  const fresh = vps.filter(v => !avoid.includes(v.id));
  if (fresh.length) vps = fresh;
  const weighted = vps.flatMap(v => (hardIn(vpIds(v)) ? [v, v] : [v]));
  const vp = pick(weighted, rng);
  const vpHard = hardIn(vpIds(vp));

  // at most one Hard part per sentence, so the sentence stays readable
  const soft = (list, idsOf) => {
    if (!vpHard) return list;
    const s = list.filter(x => !hardIn(idsOf(x)));
    return s.length ? s : list;
  };
  let people = ctx.people.filter(w => fits(patternId, vp, w));
  let adv = null;
  if (patternId === 'notalso') {
    const kinds = ['not', 'also', 'all'].filter(k => ctx.extras[k]);
    const ok = k => (k === 'not' ? !vp.flags.includes('nobu') : k === 'all' ? people.some(w => w.plural) : true);
    adv = pick(kinds.filter(ok), rng);
    if (adv === 'all') people = people.filter(w => w.plural);
  }
  const who = pick(soft(people, w => [w.id]), rng);
  const tenses = (TENSES[patternId] || []).filter(t => !(vp.flags.includes('motion') && t === 'habit'));
  const time = tenses.length ? pick(soft(ctx.times.filter(t => tenses.includes(t.tense)), t => t.tiles), rng) : null;
  const place = patternId === 'where' ? pick(soft(ctx.places, p => p.tiles), rng) : null;

  const tiles = [];
  for (const role of pat.roles) {
    if (role === 'who') tiles.push(makeTile(ctx, [who.id], role));
    else if (role === 'when') tiles.push(makeTile(ctx, time.tiles, role));
    else if (role === 'want') tiles.push(makeTile(ctx, [ctx.extras.want.id], role));
    else if (role === 'adv') tiles.push(makeTile(ctx, [ctx.extras[adv].id], role));
    else if (role === 'where') tiles.push(makeTile(ctx, place.tiles, role));
    else if (role === 'does') tiles.push(makeTile(ctx, [vp.verb], role));
    else if (role === 'what') { if (vp.object) tiles.push(makeTile(ctx, [vp.object], role)); }
    else if (role === 'end') tiles.push(makeTile(ctx, [patternId === 'question' ? ctx.extras.ma.id : ctx.extras.le.id], role));
  }
  const s = {
    pattern: patternId,
    parts: { pattern: patternId, who, vp, time, place, adv },
    tiles,
    roles: tiles.map(t => t.role),
  };
  s.english = englishChunks(s);
  s.hanzi = tiles.map(t => t.hanzi).join('') + (patternId === 'question' ? '？' : '。');
  s.pinyin = tiles.flatMap(t => t.ids.map(id => displayPinyin(ctx.words[id].pinyin))).join(' ');
  s.wordIds = tiles.flatMap(t => t.ids);
  return s;
}

// All the orders a sentence may be said in. WHEN may also open the sentence
// (昨天我看电影 = 我昨天看电影).
export function validOrders(roles) {
  const out = [roles];
  const w = roles.indexOf('when');
  if (w > 0 && roles[0] === 'who') out.push(['when', ...roles.filter(r => r !== 'when')]);
  return out;
}

// ------------------------------------------------------------------ decoys

const VERB_NEAR = [['s03_chi', 's03_he'], ['s04_kan', 's04_ting'], ['s04_da', 's04_ti'], ['s04_qu', 's04_hui_back'], ['s04_xihuan', 's04_you']];

// Decoy tiles for a role: same job in the sentence, different meaning.
// Never a tile whose hanzi matches one the sentence needs.
export function decoyTiles(ctx, s, role, rng = Math.random) {
  const needed = new Set(s.tiles.map(t => t.hanzi));
  const correct = s.tiles.find(t => t.role === role);
  const { who, vp, time, place } = s.parts;
  let cands = [];
  if (role === 'who') cands = ctx.people.filter(p => p.id !== who.id).map(p => [p.id]);
  else if (role === 'when') cands = ctx.times.filter(t => t !== time).map(t => t.tiles);
  else if (role === 'want') cands = ctx.extras.decoys.want.map(id => [id]);
  else if (role === 'adv') cands = ctx.extras.decoys.adv.map(id => [id]);
  else if (role === 'end') cands = ctx.extras.decoys.end.map(id => [id]);
  else if (role === 'where') cands = ctx.places.filter(p => p !== place).map(p => p.tiles);
  else if (role === 'does') {
    const pool = vp.object ? ctx.vps.filter(v => v.object) : ctx.vps.filter(v => !v.object);
    const near = VERB_NEAR.find(n => n.includes(vp.verb)) || [];
    const verbs = [...new Set(pool.map(v => v.verb))].filter(id => id !== vp.verb);
    const close = verbs.filter(id => near.includes(id));
    cands = [...shuffle(close, rng), ...shuffle(verbs.filter(id => !close.includes(id)), rng)].map(id => [id]);
  } else if (role === 'what') {
    const objs = [...new Set(ctx.vps.filter(v => v.object && v.object !== vp.object).map(v => v.object))];
    const same = objs.filter(o => ctx.vps.some(v => v.verb === vp.verb && v.object === o));
    cands = [...shuffle(same, rng), ...shuffle(objs.filter(o => !same.includes(o)), rng)].map(id => [id]);
    return finish(cands, false);
  }
  if (role !== 'does') cands = shuffle(cands, rng);
  return finish(cands, false);

  function finish(list) {
    const seen = new Set();
    const out = [];
    for (const ids of list) {
      if (!ids.every(id => ctx.words[id] && ctx.seen(id))) continue;
      const t = makeTile(ctx, ids, role);
      if (needed.has(t.hanzi) || seen.has(t.hanzi) || (correct && t.hanzi === correct.hanzi)) continue;
      seen.add(t.hanzi);
      out.push({ ...t, key: `decoy:${t.hanzi}`, decoy: true });
    }
    return out;
  }
}

// ------------------------------------------------------------------ the draft

export function newDraft(s) {
  return { s, slots: s.tiles.map(() => null), rerollLeft: 1, swapLeft: 1, picks: 0, offer: [], bricks: 0 };
}

export const remainingTiles = d => d.s.tiles.filter(t => !d.slots.some(x => x && x.key === t.key));

// Deals the next 3 tiles. One always fits an open position, except a
// "brick" (all decoys), which only happens while the Tile Reroll is unused.
export function deal(ctx, d, rng = Math.random, { allowBrick = true } = {}) {
  const rest = remainingTiles(d);
  const open = d.slots.filter(x => !x).length;
  if (!open) { d.offer = []; return d.offer; }
  const brick = allowBrick && d.rerollLeft > 0 && d.picks > 0 && rng() < LINEUP.BRICK_CHANCE;
  const offer = [];
  const taken = new Set();
  const addDecoy = role => {
    const t = decoyTiles(ctx, d.s, role, rng).find(x => !taken.has(x.hanzi));
    if (t) { offer.push(t); taken.add(t.hanzi); return true; }
    return false;
  };
  if (!brick) {
    const needed = pick(rest, rng);
    offer.push(needed);
    taken.add(needed.hanzi);
    addDecoy(needed.role);
  }
  // fill with decoys for the other open roles, then any role
  const roles = shuffle(rest.map(t => t.role), rng);
  for (const r of [...roles, ...shuffle(d.s.roles, rng)]) {
    if (offer.length >= LINEUP.PICK_SIZE) break;
    addDecoy(r);
  }
  if (brick && offer.length < LINEUP.PICK_SIZE) {
    // not enough decoys for a brick: fall back to a normal deal
    return deal(ctx, d, rng, { allowBrick: false });
  }
  d.offer = shuffle(offer, rng);
  if (brick) d.bricks++;
  return d.offer;
}

export function place(d, tile, slotIdx) {
  if (d.slots[slotIdx]) return false;
  if (!d.offer.some(t => t.key === tile.key)) return false;
  d.slots[slotIdx] = tile;
  d.picks++;
  d.offer = [];
  return true;
}

export function reroll(ctx, d, rng = Math.random) {
  if (d.rerollLeft <= 0) return d.offer;
  d.rerollLeft--;
  return deal(ctx, d, rng, { allowBrick: false });
}

export function swap(d, i, j) {
  if (d.swapLeft <= 0 || i === j || !d.slots[i] || !d.slots[j]) return false;
  [d.slots[i], d.slots[j]] = [d.slots[j], d.slots[i]];
  d.swapLeft--;
  return true;
}

// ------------------------------------------------------------------ grading

// Labelled positions: each slot has a role. A tile scores when it's a real
// word of the sentence in the position for its role.
export function gradeLabeled(s, slots) {
  const perSlot = slots.map((t, i) => {
    if (!t) return { status: 'empty' };
    if (t.decoy) return { status: 'wrong', tile: t, wanted: s.tiles[i] };
    if (t.role === s.roles[i]) return { status: 'ok', tile: t };
    return { status: 'turnover', tile: t, call: t.role };
  });
  return summarize(s, perSlot);
}

// Free order (All-Star): any valid order is right; the fewest tiles that are
// out of place are marked as turnovers.
export function gradeFree(s, seq) {
  const real = seq.map((t, i) => ({ t, i })).filter(x => x.t && !x.t.decoy);
  let best = null;
  for (const order of validOrders(s.roles)) {
    const want = order.filter(r => real.some(x => x.t.role === r));
    const keep = lcsKeep(real.map(x => x.t.role), want);
    if (!best || keep.size > best.size) best = keep;
  }
  const missing = s.tiles.filter(t => !seq.some(x => x && x.key === t.key));
  const perSlot = seq.map((t, i) => {
    if (!t) return { status: 'empty' };
    if (t.decoy) return { status: 'wrong', tile: t, wanted: missing.shift() || null };
    const k = real.findIndex(x => x.i === i);
    return best.has(k) ? { status: 'ok', tile: t } : { status: 'turnover', tile: t, call: t.role };
  });
  return summarize(s, perSlot);
}

// indexes of `a` that belong to a longest common subsequence with `b`
function lcsKeep(a, b) {
  const n = a.length, m = b.length;
  const L = Array.from({ length: n + 1 }, () => new Array(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) {
    L[i][j] = a[i] === b[j] ? 1 + L[i + 1][j + 1] : Math.max(L[i + 1][j], L[i][j + 1]);
  }
  const keep = new Set();
  let i = 0, j = 0;
  while (i < n && j < m) {
    if (a[i] === b[j]) { keep.add(i); i++; j++; }
    else if (L[i + 1][j] >= L[i][j + 1]) i++;
    else j++;
  }
  return keep;
}

function summarize(s, perSlot) {
  const total = s.tiles.length;
  const correct = perSlot.filter(x => x.status === 'ok').length;
  const wrong = perSlot.filter(x => x.status === 'wrong').length;
  const turnovers = perSlot.filter(x => x.status === 'turnover').length;
  const calls = [...new Set(perSlot.filter(x => x.call).map(x => x.call))];
  return { perSlot, total, correct, wrong, turnovers, realPlaced: total - wrong, calls, clean: correct === total };
}

// ------------------------------------------------------------------ scoring

export function lineupScore(g, peeks = 0) {
  return Math.max(0, Math.round((100 * g.correct) / g.total) - LINEUP.PEEK_COST * peeks);
}

export function record(score) {
  const w = Math.round((82 * score) / 100);
  return { w, l: 82 - w, text: `${w}-${82 - w}` };
}

// lineups: [{ score, correct, total, realPlaced, swaps, peeks, ms }]
export function seasonAxes(lineups) {
  const sum = k => lineups.reduce((a, x) => a + (x[k] || 0), 0);
  const score = lineups.length ? Math.round(sum('score') / lineups.length) : 0;
  const real = sum('realPlaced');
  const order = real ? Math.round((100 * sum('correct')) / real) : 0;
  const words = sum('total') ? Math.round((100 * real) / sum('total')) : 0;
  const clean = Math.max(0, 100 - LINEUP.SWAP_COST * sum('swaps') - LINEUP.PEEK_CLEAN_COST * sum('peeks'));
  const timed = lineups.filter(x => x.ms != null);
  const avgS = timed.length ? timed.reduce((a, x) => a + x.ms, 0) / timed.length / 1000 : null;
  let pace = 0;
  if (avgS != null) {
    const f = (avgS - LINEUP.PACE_FULL_S) / (LINEUP.PACE_ZERO_S - LINEUP.PACE_FULL_S);
    pace = Math.round(100 * Math.min(1, Math.max(0, 1 - f)) * (score / 100));
  }
  return { score, order, words, clean, pace, avgS };
}

// ------------------------------------------------------------------ pattern boxes

// state: { box: 0|1|2|3, clean: n, lastCleanSeason: id }
export function patternAfter(st = { box: 0, clean: 0 }, clean, seasonId) {
  const s = { box: 0, clean: 0, lastCleanSeason: null, ...st };
  if (!clean) return { ...s, box: 1, clean: 0, lastCleanSeason: null };
  if (!s.box) return { ...s, box: 2, clean: 0, lastCleanSeason: seasonId };
  if (s.lastCleanSeason === seasonId) return s;   // two clean in one season count once
  const n = s.clean + 1;
  if (n >= 2) return { ...s, box: Math.min(3, s.box + 1), clean: 0, lastCleanSeason: seasonId };
  return { ...s, clean: n, lastCleanSeason: seasonId };
}

const PATTERN_WEIGHT = { 0: 3, 1: 4, 2: 2, 3: 1 };

// n patterns for a season, weighted toward Hard, no pattern more than twice
// (when there is a choice).
export function pickPatterns(ids, states, n = LINEUP.LINEUPS_PER_SEASON, rng = Math.random) {
  const out = [];
  const count = {};
  for (let i = 0; i < n; i++) {
    const ok = ids.filter(id => (count[id] || 0) < 2 || ids.length === 1);
    const list = ok.length ? ok : ids;
    const total = list.reduce((a, id) => a + PATTERN_WEIGHT[states[id]?.box || 0], 0);
    let r = rng() * total;
    let chosen = list[list.length - 1];
    for (const id of list) { if ((r -= PATTERN_WEIGHT[states[id]?.box || 0]) <= 0) { chosen = id; break; } }
    out.push(chosen);
    count[chosen] = (count[chosen] || 0) + 1;
  }
  return out;
}

// ------------------------------------------------------------------ levels

export function levelUnlocked(levels, levelId, history = {}) {
  const i = levels.findIndex(l => l.id === levelId);
  if (i <= 0) return true;
  const prev = levels[i - 1].id;
  return (history[prev]?.good || 0) >= LINEUP.LEVEL_UP_SEASONS;
}
