// Mandarin Lineup: screens and flow. Rules live in engine.js, sentence parts
// in data/lineup.json. Design: scratchpad/design-mandarin-lineup.md

import { initShell, modal, esc, attachLongPress } from '../shared/shell.js';
import { ROOT } from '../shared/data.js';
import * as P from '../shared/progress.js';
import * as B from '../shared/backup.js';
import { displayPinyin } from '../shared/decoys.js';
import { radar } from '../shared/radar.js';
import { confetti } from '../shared/confetti.js';
import * as E from './engine.js';

const { LINEUP, POSITION, ROLE_LABEL } = E;
const app = document.getElementById('app');
const PREF_KEY = 'ctrain.v1.lineup.prefs';

// short names for fouls in the results and the report
const CALL_SHORT = {
  who: 'WHO starts the sentence', when: 'WHEN before the action', want: '想 right before the action',
  adv: '不/也/都 before the action', where: 'WHERE (在…) before the action', does: 'Action in the middle',
  what: 'WHAT right after the action', end: '吗/了 at the very end',
};

const shell = await initShell({ current: 'lineup', title: 'Mandarin Lineup', mode: '' });
const D = shell.data;
app.before(shell.subtitle);

let LD;
try {
  const res = await fetch(new URL('data/lineup.json', ROOT), { cache: 'no-cache' });
  LD = await res.json();
} catch (e) {
  app.innerHTML = `<p class="error">Could not load the sentence data. Check your connection and reload.</p>`;
  throw e;
}

let season = null; // the season in progress
let L = null;      // the lineup in progress


// ---------------------------------------------------------------- prefs, sound

function prefs() { return { sound: true, seenHowTo: false, ...P.read(PREF_KEY, {}) }; }
function savePrefs(p) { P.write(PREF_KEY, p); }

let audio = null;
function initAudio() {
  if (audio || !prefs().sound) return;
  try { audio = new (window.AudioContext || window.webkitAudioContext)(); } catch { audio = null; }
}
function tone(type, f0, f1, dur, vol, delay = 0) {
  const t = audio.currentTime + delay;
  const o = audio.createOscillator();
  const v = audio.createGain();
  o.type = type;
  o.frequency.setValueAtTime(f0, t);
  if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + dur);
  v.gain.setValueAtTime(vol, t);
  v.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(v); v.connect(audio.destination);
  o.start(t); o.stop(t + dur);
}
function noise(dur, vol, freq, delay = 0) {
  const t = audio.currentTime + delay;
  const buf = audio.createBuffer(1, Math.round(audio.sampleRate * dur), audio.sampleRate);
  const ch = buf.getChannelData(0);
  for (let i = 0; i < ch.length; i++) ch[i] = (Math.random() * 2 - 1) * (1 - i / ch.length);
  const src = audio.createBufferSource();
  src.buffer = buf;
  const bp = audio.createBiquadFilter();
  bp.type = 'bandpass'; bp.frequency.value = freq; bp.Q.value = 0.8;
  const v = audio.createGain();
  v.gain.setValueAtTime(vol, t);
  src.connect(bp); bp.connect(v); v.connect(audio.destination);
  src.start(t);
}
function sfx(name) {
  if (!audio || !prefs().sound) return;
  if (audio.state === 'suspended') audio.resume();
  if (name === 'tap') tone('sine', 660, 660, 0.05, 0.06);
  else if (name === 'place') tone('triangle', 520, 780, 0.08, 0.08);
  else if (name === 'swish') noise(0.25, 0.35, 2200);
  else if (name === 'whistle') { tone('square', 2600, 2600, 0.12, 0.04); tone('square', 2900, 2900, 0.16, 0.04, 0.13); }
  else if (name === 'buzzer') tone('sawtooth', 150, 140, 0.7, 0.08);
  else if (name === 'cheer') { noise(1.4, 0.5, 900); noise(1.2, 0.3, 1800, 0.15); }
  else if (name === 'tick') tone('square', 1400, 1400, 0.018, 0.025);
  else if (name === 'stop') { tone('triangle', 330, 220, 0.09, 0.12); noise(0.05, 0.12, 3000); }
  else if (name === 'unlock') [1, 1.25, 1.5, 2].forEach((m, i) => tone('triangle', 660 * m, 660 * m, 0.2, 0.07, i * 0.08));
}

// ---------------------------------------------------------------- context

const seen = id => { const st = P.state(id); return st.box > 0 || st.seen > 0; };
function context() {
  return E.prepare(LD, D.words, { seen, hard: id => P.state(id).box === 1 });
}

function levelPatterns(ctx, level) {
  return level.patterns.filter(p => E.patternPossible(ctx, p));
}

// ---------------------------------------------------------------- home

function renderHome() {
  season = null; L = null;
  document.body.classList.remove('playing');
  shell.setMode('');
  const s = P.settings();
  const ctx = context();
  const u = E.unlockStatus(s.stage, ctx);
  const ls = P.lineupState();

  if (!u.ok) {
    const row = (done, text) => `<li class="${done ? 'done' : ''}"><span class="tick">${done ? '✓' : '·'}</span><span>${text}</span></li>`;
    app.innerHTML = `
      <div class="locked-card">
        <div class="lock">🔒</div>
        <h2>Unlocks at Stage ${u.needStage}</h2>
        <p>Build sentences from the words you know, basketball style. First you need enough words to make a lineup:</p>
        <ul class="checklist">
          ${row(u.stage >= u.needStage, `Reach Stage ${u.needStage} in Hanzi Triage <b>(you're on Stage ${u.stage})</b>`)}
          ${row(u.people >= u.needPeople, `Meet ${u.needPeople} people words like 我, 妈妈, 哥哥 <b>(${u.people})</b>`)}
          ${row(u.pairs >= u.needPairs, `Meet ${u.needPairs} action + thing pairs like 吃 + 苹果 <b>(${u.pairs})</b>`)}
        </ul>
        <a class="btn primary" href="${new URL('triage/', ROOT).href}">Play Hanzi Triage</a>
      </div>`;
    return;
  }

  const boxes = Object.values(ls.patterns);
  const hardP = boxes.filter(p => p.box === 1).length;
  const easyP = boxes.filter(p => p.box === 3).length;
  const unlocked = LD.levels.filter(l => E.levelUnlocked(LD.levels, l.id, ls.history) && levelPatterns(ctx, l).length);
  const top = unlocked[unlocked.length - 1]?.id;
  const pr = prefs();
  app.innerHTML = `
    <p class="pool-line">${ctx.people.length} people · ${ctx.vps.length} plays${boxes.length ? ` · patterns: ${hardP} hard · ${easyP} easy` : ''}</p>
    <div class="mode-list">
      ${LD.levels.map((l, i) => {
        const open = unlocked.some(x => x.id === l.id);
        const h = ls.history[l.id];
        const best = h && h.seasons ? `${E.record(h.best).text} ${E.rankFor(h.best)}` : '';
        const prev = LD.levels[i - 1];
        const need = prev ? `${LINEUP.LEVEL_UP_SEASONS} A seasons at ${prev.name} (${Math.min(ls.history[prev.id]?.good || 0, LINEUP.LEVEL_UP_SEASONS)}/${LINEUP.LEVEL_UP_SEASONS})` : '';
        const desc = { rookie: '3 positions', starter: '+ when, want, not, 了', pro: '+ where', allstar: 'no labels' }[l.id] || '';
        return open
          ? `<button class="row-btn mode-btn ${l.id === top ? 'primary' : ''}" data-level="${l.id}">
               <span class="play">▶</span><span class="name">${esc(l.name)}</span><span class="count">${desc}</span><span class="best">${best}</span></button>`
          : `<div class="row-btn mode-btn locked"><span class="play">🔒</span><span class="name">${esc(l.name)}</span><span class="count">${esc(need)}</span></div>`;
      }).join('')}
    </div>
    <div class="opts">
      <button class="opt-chip" data-pref="sound">sound: <b>${pr.sound ? 'on' : 'off'}</b></button>
      <button class="opt-chip" data-act="howto">how to play</button>
    </div>
    <p class="note">5 lineups a season · a perfect season is 82-0</p>`;
  app.querySelectorAll('[data-level]').forEach(b => b.addEventListener('click', () => startSeason(b.dataset.level)));
  app.querySelector('[data-pref=sound]').addEventListener('click', () => { const p = prefs(); p.sound = !p.sound; savePrefs(p); renderHome(); });
  app.querySelector('[data-act=howto]').addEventListener('click', () => howTo());
}

function howTo(onDone) {
  modal({
    title: 'How to play',
    body: `<ol class="howto">
      <li>Read the English at the top. That's the <b>play call</b>.</li>
      <li>Each Chinese word is a <b>player</b>. Every player has a position: WHO, WHEN, DOES, WHAT…</li>
      <li>Each pick shows 3 tiles. <b>Tap a tile, then tap its position</b>.</li>
      <li>No tile fits? Use your <b>Reroll</b>. Put two in the wrong spots? Use your <b>Swap</b>.</li>
      <li>Hold a tile to peek at its meaning (costs a few points).</li>
      <li>Tap <b>Lock in</b>. A perfect lineup is <b>82-0</b>.</li>
    </ol>`,
    dismissible: false,
    actions: [{ label: 'Got it', kind: 'primary', onClick: () => { const p = prefs(); p.seenHowTo = true; savePrefs(p); onDone?.(); } }],
  });
}

// ---------------------------------------------------------------- season

function startSeason(levelId) {
  initAudio();
  if (!prefs().seenHowTo) { howTo(() => startSeason(levelId)); return; }
  const ctx = context();
  const level = LD.levels.find(l => l.id === levelId);
  const ls = P.lineupState();
  const pats = levelPatterns(ctx, level);
  if (!pats.length) return;
  season = {
    id: P.newRunId(),
    level,
    ctx,
    order: E.pickPatterns(pats, ls.patterns, LINEUP.LINEUPS_PER_SEASON),
    patterns: { ...ls.patterns },
    recent: [...(ls.recent || [])],
    i: -1,
    lineups: [],
    startT: Date.now(),
  };
  shell.setMode(level.name.toLowerCase());
  document.body.classList.add('playing');
  nextLineup();
}

function nextLineup() {
  season.i++;
  if (season.i >= season.order.length) { finishSeason(); return; }
  const ctx = season.ctx;
  const s = E.buildSentence(ctx, season.order[season.i], Math.random, { avoid: season.recent });
  season.recent.push(s.parts.vp.id);
  season.recent = season.recent.slice(-LINEUP.RECENT_AVOID);
  const d = E.newDraft(s);
  E.deal(ctx, d);
  L = { s, d, peeks: 0, peeked: new Set(), swaps: 0, selected: null, swapping: null, t0: performance.now(), timingInvalid: document.hidden, locked: false };
  renderDraft();
}

document.addEventListener('visibilitychange', () => { if (document.hidden && L && !L.locked) L.timingInvalid = true; });

// ---------------------------------------------------------------- draft screen

const labelsOn = () => season.level.labels === 'roles';

function englishHtml(s, colors) {
  return s.english.map(c => colors ? `<span class="r-${c.role}">${esc(c.text)}</span>` : esc(c.text)).join(' ');
}

function tileHtml(t) {
  const n = [...t.hanzi].length;
  return `<span class="han tile-han len${Math.min(n, 4)}">${esc(t.hanzi)}</span>`;
}

function renderDraft() {
  const { s, d } = L;
  const lv = season.level;
  const open = d.slots.filter(x => !x).length;
  const pickNo = d.slots.length - open + 1;
  app.innerHTML = `
    <div class="arena" id="arena">
      <div class="hud-top">
        <button class="hud-btn" id="quitBtn" aria-label="Quit">✕</button>
        <span class="hud-mode">${esc(lv.name)}</span>
        <span class="hud-prog">LINEUP ${season.i + 1}/${season.order.length}</span>
      </div>
      <div class="call">
        <span class="label">The play</span>
        <p class="call-en">"${englishHtml(s, lv.colors)}"</p>
      </div>
      <div class="court ${lv.colors ? 'colors' : ''}" id="court" style="--n:${d.slots.length}">
        ${d.slots.map((t, i) => {
          const role = s.roles[i];
          const lab = labelsOn() ? `<span class="role r-${role}">${ROLE_LABEL[role]}</span><span class="pos">${POSITION[role]}</span>` : `<span class="pos">${i + 1}</span>`;
          const cls = [t ? 'filled' : 'empty', L.swapping === i ? 'swap-sel' : '', (L.selected && !t) || (L.swapping != null && t) ? 'glow' : '', role === 'end' ? 'sixth' : ''].join(' ');
          return `<button class="slot ${cls}" data-slot="${i}" style="grid-column:${i + 1}">${t ? tileHtml(t) : '<span class="empty-dot"></span>'}</button><div class="slot-lab" style="grid-column:${i + 1}">${lab}</div>`;
        }).join('')}
      </div>
      <div class="draft">
        ${open ? `
          <div class="pick-head"><span class="label">Pick ${pickNo} of ${d.slots.length}</span><span class="hint" id="hint">${L.selected ? 'now tap its position' : 'tap a tile · hold to peek'}</span></div>
          <div class="offer">${d.offer.map(t => `<button class="tile ${L.selected?.key === t.key ? 'sel' : ''}" data-tile="${esc(t.key)}">${tileHtml(t)}</button>`).join('')}</div>`
        : `<div class="pick-head"><span class="label">Lineup set</span><span class="hint" id="hint">${d.swapLeft && L.swapping == null ? 'swap two players, or lock in' : ''}</span></div>
          <div class="offer">${'<div class="tile ghost"></div>'.repeat(3)}</div>`}
        <div class="draft-btns">
          <button class="btn small" id="rerollBtn" ${d.rerollLeft && open ? '' : 'disabled'}>🔄 Reroll (${d.rerollLeft})</button>
          <button class="btn small ${L.swapping != null ? 'primary' : ''}" id="swapBtn" ${d.swapLeft && d.slots.filter(Boolean).length >= 2 ? '' : 'disabled'}>⇄ Swap (${d.swapLeft})</button>
        </div>
        <button class="btn primary lock" id="lockBtn" ${open ? 'disabled' : ''}>Lock in</button>
      </div>
    </div>`;

  document.getElementById('quitBtn').addEventListener('click', confirmQuit);
  app.querySelectorAll('[data-tile]').forEach(b => {
    const t = d.offer.find(x => x.key === b.dataset.tile);
    attachLongPress(b, () => { b.dataset.peeked = Date.now(); peek(t); });
    b.addEventListener('click', () => {
      if (justPeeked(b)) return;
      L.selected = L.selected?.key === t.key ? null : t;
      L.swapping = null;
      sfx('tap');
      renderDraft();
    });
  });
  app.querySelectorAll('[data-slot]').forEach(b => {
    const i = Number(b.dataset.slot);
    const t = d.slots[i];
    if (t) attachLongPress(b, () => { b.dataset.peeked = Date.now(); peek(t); });
    b.addEventListener('click', () => {
      if (justPeeked(b)) return;
      onSlot(i);
    });
  });
  document.getElementById('rerollBtn').addEventListener('click', () => {
    E.reroll(season.ctx, d);
    L.selected = null;
    sfx('tap');
    renderDraft();
  });
  document.getElementById('swapBtn').addEventListener('click', () => {
    L.swapping = L.swapping == null ? -1 : null;
    L.selected = null;
    renderDraft();
    if (L.swapping === -1) setHint('tap the first player to swap');
  });
  document.getElementById('lockBtn').addEventListener('click', lockIn);

  // a fresh deal spins in like a slot machine (only once per deal)
  const sig = d.offer.map(t => t.key).join('|');
  if (sig && L.rolledFor !== sig) { L.rolledFor = sig; rollOffer(); }
}

// --- slot-machine reels for a fresh deal ---
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;
const ROLL = { CELLS: 9, FIRST_MS: 520, STAGGER_MS: 170 };

function reelPool() {
  const c = season.ctx;
  const ids = [...c.people.map(p => p.id), ...c.vps.flatMap(v => [v.verb, v.object].filter(Boolean)), ...c.times.map(t => t.tiles[0])];
  return [...new Set(ids)].map(id => D.words[id]?.hanzi).filter(Boolean);
}

function rollOffer() {
  if (REDUCED) return;
  const offer = app.querySelector('.offer');
  const tiles = [...app.querySelectorAll('.offer .tile[data-tile]')];
  if (!offer || !tiles.length) return;
  const pool = reelPool();
  offer.classList.add('rolling');
  // reel time doesn't count against Pace
  L.rollMs = (L.rollMs || 0) + ROLL.FIRST_MS + (tiles.length - 1) * ROLL.STAGGER_MS;
  let left = tiles.length;
  tiles.forEach((el, n) => {
    const h = el.clientHeight;
    const final = el.innerHTML;
    const fillers = Array.from({ length: ROLL.CELLS }, () => pool[Math.floor(Math.random() * pool.length)]);
    el.innerHTML = `<span class="reel" style="--cell-h:${h}px">${fillers.map(hz => `<span class="cell">${tileHtml({ hanzi: hz })}</span>`).join('')}<span class="cell">${final}</span></span>`;
    const reel = el.firstElementChild;
    const end = -ROLL.CELLS * h;
    const dur = ROLL.FIRST_MS + n * ROLL.STAGGER_MS;
    const anim = reel.animate([
      { transform: 'translateY(0)', filter: 'blur(0)' },
      { transform: `translateY(${end * 0.35}px)`, filter: 'blur(1.6px)', offset: 0.25 },
      { transform: `translateY(${end - 7}px)`, filter: 'blur(0.4px)', offset: 0.82 },
      { transform: `translateY(${end}px)`, filter: 'blur(0)' },
    ], { duration: dur, easing: 'cubic-bezier(.3,.6,.4,1)', fill: 'forwards' });
    // ticks slow down as the reel does
    for (let k = 0; k < 7; k++) setTimeout(() => sfx('tick'), dur * 0.82 * (1 - (1 - k / 7) ** 1.6));
    anim.onfinish = () => {
      if (!el.isConnected) return;
      el.innerHTML = final;
      el.classList.add('landed');
      sfx('stop');
      if (--left === 0) offer.classList.remove('rolling');
    };
  });
}

// the tap that ends a long-press peek shouldn't also select / place the tile
function justPeeked(b) {
  const t = Number(b.dataset.peeked || 0);
  delete b.dataset.peeked;
  return Date.now() - t < 1500;
}

function setHint(text) { const h = document.getElementById('hint'); if (h) h.textContent = text; }

function onSlot(i) {
  const d = L.d;
  if (L.swapping != null) {
    if (!d.slots[i]) return;
    if (L.swapping === -1) { L.swapping = i; renderDraft(); setHint('now tap the other player'); return; }
    if (L.swapping === i) { L.swapping = -1; renderDraft(); return; }
    if (E.swap(d, L.swapping, i)) { L.swaps++; sfx('place'); }
    L.swapping = null;
    renderDraft();
    return;
  }
  if (d.slots[i]) return;
  if (!L.selected) { setHint('pick a tile first'); return; }
  E.place(d, L.selected, i);
  L.selected = null;
  sfx('place');
  if (d.slots.some(x => !x)) E.deal(season.ctx, d);
  renderDraft();
}

function peek(t) {
  if (!L.peeked.has(t.key)) { L.peeked.add(t.key); L.peeks++; }
  const ws = t.ids.map(id => D.words[id]);
  modal({
    title: 'Peek',
    body: `<div class="peek"><div class="han big">${esc(t.hanzi)}</div>
      <div class="py">${esc(ws.map(w => displayPinyin(w.pinyin)).join(' '))}</div>
      <div class="en">${esc(ws.map(w => w.english).join(' + '))}</div></div>
      <p class="note">Peeking costs ${LINEUP.PEEK_COST} points (once per tile).</p>`,
    actions: [{ label: 'OK', kind: 'primary' }],
  });
}

function confirmQuit() {
  modal({
    title: 'Quit this season?',
    body: '<p>You\'ll go back to the home screen with no score for this season.</p>',
    actions: [{ label: 'Keep playing' }, { label: 'Quit', kind: 'danger', onClick: () => { document.body.classList.remove('playing'); renderHome(); } }],
  });
}

// ---------------------------------------------------------------- lock in + simulate

function lockIn() {
  const { s, d } = L;
  if (d.slots.some(x => !x)) return;
  L.locked = true;
  const ms = L.timingInvalid ? null : Math.max(0, Math.round(performance.now() - L.t0 - (L.rollMs || 0)));
  const g = labelsOn() ? E.gradeLabeled(s, d.slots) : E.gradeFree(s, d.slots);
  const score = E.lineupScore(g, L.peeks);
  const rec = { s, g, score, correct: g.correct, total: g.total, realPlaced: g.realPlaced, swaps: L.swaps, peeks: L.peeks, ms, slots: [...d.slots] };
  season.lineups.push(rec);

  // log every word (counted: false, so word boxes don't move; design §9.1)
  const placed = new Set(d.slots.filter(t => t && !t.decoy).map(t => t.key));
  const now = Date.now();
  for (const t of s.tiles) {
    const ok = placed.has(t.key);
    for (const w of t.ids) {
      P.logAttempt({ w, g: 'lineup', d: 'e2h', ok, idk: false, ms: null, run: season.id, counted: false, t: now, mode: season.level.id });
    }
  }
  // the grammar point's own box
  const pid = s.pattern;
  season.patterns[pid] = { ...E.patternAfter(season.patterns[pid], g.clean, season.id), t: now };

  simulate(rec);
}

function simulate(rec) {
  const { s, g } = rec;
  const target = E.record(rec.score);
  app.querySelectorAll('.draft').forEach(x => x.remove());
  const court = document.getElementById('court');
  const board = document.createElement('div');
  board.className = 'scoreboard';
  board.innerHTML = `<span class="label">Simulating season</span><span class="rec" id="rec">0-0</span>`;
  court.after(board);

  const slots = [...court.querySelectorAll('.slot')];
  let i = 0, done = false;
  const finish = () => {
    if (done) return;
    done = true;
    slots.forEach((el, k) => el.classList.add(g.perSlot[k].status));
    document.getElementById('rec').textContent = target.text;
    boxScore(rec);
  };
  const stepTile = () => {
    if (done) return;
    if (i >= slots.length) { setTimeout(finish, 250); return; }
    const st = g.perSlot[i].status;
    slots[i].classList.add(st);
    sfx(st === 'ok' ? 'swish' : 'whistle');
    i++;
    setTimeout(stepTile, 260);
  };
  // the record ticks up while the tiles light up
  const t0 = performance.now(), dur = 260 * slots.length + 200;
  const tick = now => {
    if (done) return;
    const k = Math.min(1, (now - t0) / dur);
    const games = Math.round(82 * k);
    const w = Math.round(games * target.w / 82);
    document.getElementById('rec').textContent = `${w}-${games - w}`;
    if (k < 1) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
  stepTile();
  document.getElementById('arena').addEventListener('pointerdown', finish, { once: true });
}

function boxScore(rec) {
  const { s, g } = rec;
  const target = E.record(rec.score);
  const perfect = g.clean && rec.peeks === 0;
  if (perfect) { confetti({ count: 70, y: 0.35, power: 0.8 }); sfx('cheer'); }
  const fouls = [];
  for (const x of g.perSlot) {
    if (x.status === 'wrong') {
      const want = x.wanted;
      const en = want ? want.ids.map(id => D.words[id].english).join(' ') : '';
      fouls.push(`<li><b class="bad">Wrong player:</b> <span class="han">${esc(x.tile.hanzi)}</span>${want ? ` — the play needed <span class="han">${esc(want.hanzi)}</span> (${esc(en)})` : ''}</li>`);
    }
  }
  for (const c of g.calls) fouls.push(`<li><b class="bad">Turnover:</b> ${esc(LD.calls[c])}</li>`);
  const last = season.i + 1 >= season.order.length;
  const box = document.createElement('div');
  box.className = 'boxscore';
  box.innerHTML = `
    <div class="bs-head ${perfect ? 'perfect' : ''}">${perfect ? 'PERFECT LINEUP' : `${g.correct}/${g.total} players right${rec.peeks ? ` · ${rec.peeks} peek${rec.peeks > 1 ? 's' : ''}` : ''}`}</div>
    <div class="answer">
      <div class="han ans-han">${esc(s.hanzi)}</div>
      <div class="ans-py">${esc(s.pinyin)}</div>
      <div class="ans-en">${esc(E.englishText(s))}</div>
    </div>
    ${fouls.length ? `<ul class="fouls">${fouls.join('')}</ul>` : ''}
    <div class="btn-row bs-btns">
      <button class="btn small flag" id="flagBtn" title="This sentence reads oddly">🚩</button>
      <button class="btn primary" id="nextBtn">${g.clean ? (last ? 'See the season' : 'Next lineup') : 'Fix it'}</button>
    </div>`;
  document.querySelector('.scoreboard').after(box);
  document.getElementById('rec').textContent = target.text;
  box.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  document.getElementById('flagBtn').addEventListener('click', e => {
    const l = P.lineupState();
    if (!l.flags.some(f => f.hanzi === s.hanzi)) l.flags.push({ hanzi: s.hanzi, english: E.englishText(s), t: Date.now() });
    l.flags = l.flags.slice(-20);
    P.saveLineupState(l);
    e.currentTarget.textContent = '🚩 flagged';
    e.currentTarget.disabled = true;
  });
  document.getElementById('nextBtn').addEventListener('click', () => (g.clean ? nextLineup() : quickFix(rec)));
}

// After a foul he rebuilds the sentence correctly (not scored).
function quickFix(rec) {
  const { s } = rec;
  const tray = shuffleKeepNotSorted(s.tiles);
  let k = 0;
  const render = () => {
    app.innerHTML = `
      <div class="arena">
        <div class="hud-top">
          <button class="hud-btn" id="quitBtn" aria-label="Quit">✕</button>
          <span class="hud-mode">Quick fix</span>
          <span class="hud-prog">LINEUP ${season.i + 1}/${season.order.length}</span>
        </div>
        <div class="call"><span class="label">Build it right</span><p class="call-en">"${englishHtml(s, season.level.colors)}"</p></div>
        <div class="court ${season.level.colors ? 'colors' : ''}" style="--n:${s.tiles.length}">
          ${s.tiles.map((t, i) => `<div class="slot ${i < k ? 'filled ok' : 'empty'}" style="grid-column:${i + 1}">${i < k ? tileHtml(t) : '<span class="empty-dot"></span>'}</div>
            <div class="slot-lab" style="grid-column:${i + 1}"><span class="role r-${t.role}">${ROLE_LABEL[t.role]}</span></div>`).join('')}
        </div>
        <p class="note">Tap the players in order, left to right.</p>
        <div class="offer fix" style="--n:${s.tiles.length}">${tray.map(t => `<button class="tile ${s.tiles.indexOf(t) < k ? 'used' : ''}" data-k="${esc(t.key)}" ${s.tiles.indexOf(t) < k ? 'disabled' : ''}>${tileHtml(t)}</button>`).join('')}</div>
        ${k >= s.tiles.length ? `<button class="btn primary lock" id="nextBtn">${season.i + 1 >= season.order.length ? 'See the season' : 'Next lineup'}</button>` : ''}
      </div>`;
    document.getElementById('quitBtn').addEventListener('click', confirmQuit);
    app.querySelectorAll('[data-k]').forEach(b => b.addEventListener('click', () => {
      const t = s.tiles.find(x => x.key === b.dataset.k);
      if (t === s.tiles[k]) { k++; sfx('place'); render(); }
      else { b.classList.remove('shake'); void b.offsetWidth; b.classList.add('shake'); sfx('whistle'); }
    }));
    document.getElementById('nextBtn')?.addEventListener('click', nextLineup);
  };
  render();
}

function shuffleKeepNotSorted(tiles) {
  let out;
  do { out = [...tiles].sort(() => Math.random() - 0.5); } while (tiles.length > 1 && out.every((t, i) => t === tiles[i]));
  return out;
}

// ---------------------------------------------------------------- season end

function finishSeason() {
  const lv = season.level;
  const ax = E.seasonAxes(season.lineups);
  const rank = E.rankFor(ax.score);
  const rec = E.record(ax.score);
  const foulCount = {};
  const wrong = [];
  for (const l of season.lineups) {
    for (const c of l.g.calls) foulCount[c] = (foulCount[c] || 0) + 1;
    for (const x of l.g.perSlot) if (x.status === 'wrong' && x.wanted) wrong.push({ got: x.tile.hanzi, wanted: x.wanted.hanzi });
  }
  const run = {
    level: lv.id, levelName: lv.name, score: ax.score, rank, record: rec.text,
    order: ax.order, words: ax.words, clean: ax.clean, pace: ax.pace, avgS: ax.avgS,
    durationSec: Math.round((Date.now() - season.startT) / 1000),
    fouls: Object.entries(foulCount).map(([call, n]) => ({ call, n, label: CALL_SHORT[call] })),
    wrong: wrong.slice(0, 8),
    swaps: season.lineups.reduce((a, l) => a + l.swaps, 0),
    peeks: season.lineups.reduce((a, l) => a + l.peeks, 0),
    patternNames: Object.fromEntries(LD.patterns.map(p => [p.id, p.name])),
  };
  const before = LD.levels.filter(l => E.levelUnlocked(LD.levels, l.id, P.lineupState().history)).length;
  const { isBest, prevBest, history } = P.recordLineupRun(run, season.patterns, { goodScore: LINEUP.LEVEL_UP_SCORE });
  const l = P.lineupState(); l.recent = season.recent; P.saveLineupState(l);
  const after = LD.levels.filter(x => E.levelUnlocked(LD.levels, x.id, history));
  const newLevel = after.length > before ? after[after.length - 1] : null;
  P.maybeCompact();
  B.buildReport(D, { game: 'lineup' }).then(r => B.autoSend(r.fields)).catch(e => console.warn('backup failed', e));
  renderResults(run, season.lineups, isBest && prevBest != null, newLevel);
  season = null; L = null;
}

function renderResults(run, lineups, newBest, newLevel) {
  document.body.classList.remove('playing');
  shell.setMode('');
  const perfect = run.score === 100;
  const secs = v => (v == null ? '–' : `${Math.round(v)} s`);
  const row = (ico, name, detail, pts) => `
    <div class="row"><span class="ico">${ico}</span><span>${name}</span><span class="detail">${detail}</span><span class="pts">${pts}</span><span class="rk">${E.rankFor(pts)}</span></div>`;
  const right = lineups.reduce((a, l) => a + l.correct, 0);
  const real = lineups.reduce((a, l) => a + l.realPlaced, 0);
  const total = lineups.reduce((a, l) => a + l.total, 0);
  const foulItems = [];
  lineups.forEach((l, i) => { if (!l.g.clean) foulItems.push({ i, l }); });
  app.innerHTML = `
    ${newLevel ? `<div class="banner">${esc(newLevel.name)} unlocked</div>` : ''}
    <div class="score-head"><span class="label">${esc(run.levelName)} season</span></div>
    <div class="big"><span class="num rec-num">${run.record}</span><span class="rank">${run.rank}</span></div>
    ${perfect ? '<div class="new-best">PERFECT SEASON</div>' : newBest ? '<div class="new-best">NEW BEST RECORD</div>' : '<div style="height:10px"></div>'}
    ${radar({ Order: run.order, Words: run.words, Clean: run.clean, Pace: run.pace })}
    <div class="rows">
      ${row('🧭', 'Order', `${right}/${real} in the right spot`, run.order)}
      ${row('🀄', 'Words', `${real}/${total} right players`, run.words)}
      ${row('🧼', 'Clean', `${run.swaps} swap${run.swaps === 1 ? '' : 's'} · ${run.peeks} peek${run.peeks === 1 ? '' : 's'}`, run.clean)}
      ${row('⏱', 'Pace', `${secs(run.avgS)} per lineup`, run.pace)}
    </div>
    ${foulItems.length ? `
      <div class="label miss-label">Fouls · tap to see the play</div>
      <div class="foul-list">${foulItems.map(({ i, l }) => `<button class="row-btn foul-btn" data-i="${i}"><span class="han">${esc(l.s.hanzi)}</span><span class="why">${esc(foulSummary(l))}</span></button>`).join('')}</div>`
      : '<p class="note">No fouls. Clean season!</p>'}
    <div class="btn-row end-btns">
      <button class="btn" data-act="share">Share</button>
      <button class="btn primary" data-act="again">Next season</button>
    </div>
    <button class="link-btn" data-act="home">back to Mandarin Lineup</button>`;
  window.scrollTo(0, 0);
  if (perfect) { confetti({ count: 180, y: 0.3, power: 1.2 }); sfx('cheer'); }
  else if (newLevel) sfx('unlock');
  else sfx('buzzer');
  app.querySelectorAll('[data-i]').forEach(b => b.addEventListener('click', () => {
    const l = lineups[Number(b.dataset.i)];
    modal({
      title: 'The play',
      body: `<div class="answer"><div class="han ans-han">${esc(l.s.hanzi)}</div><div class="ans-py">${esc(l.s.pinyin)}</div><div class="ans-en">${esc(E.englishText(l.s))}</div></div>
        <p class="note">You played: <span class="han">${esc(l.slots.map(t => t.hanzi).join(' · '))}</span></p>
        <ul class="fouls">${l.g.calls.map(c => `<li>${esc(LD.calls[c])}</li>`).join('')}</ul>`,
      actions: [{ label: 'OK', kind: 'primary' }],
    });
  }));
  app.querySelector('[data-act=share]').addEventListener('click', () => shell.share());
  app.querySelector('[data-act=again]').addEventListener('click', () => startSeason(run.level));
  app.querySelector('[data-act=home]').addEventListener('click', () => renderHome());
}

function foulSummary(l) {
  const bits = [];
  if (l.g.wrong) bits.push(`${l.g.wrong} wrong player${l.g.wrong > 1 ? 's' : ''}`);
  if (l.g.turnovers) bits.push(`${l.g.turnovers} turnover${l.g.turnovers > 1 ? 's' : ''}`);
  return bits.join(' · ');
}

// start (last, so every const above is defined)
renderHome();

// play-testing hook: open lineup/?debug to poke at the game from the console
if (new URLSearchParams(location.search).has('debug')) {
  window.__lineup = { get season() { return season; }, get L() { return L; }, E, ctx: () => context() };
}
