// Scope & Strike: screens, controls and game flow. Rules live in engine.js,
// the canvas scene in field.js. Design: scratchpad/design-scope-strike.md

import { initShell, modal, esc } from '../shared/shell.js';
import * as P from '../shared/progress.js';
import * as B from '../shared/backup.js';
import { displayPinyin } from '../shared/decoys.js';
import { radar } from '../shared/radar.js';
import * as E from './engine.js';
import { Field } from './field.js';

const { SCOPE } = E;
const app = document.getElementById('app');
const PREF_KEY = 'ctrain.v1.scope';
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

const shell = await initShell({ current: 'scope', title: 'Scope & Strike', mode: '' });
const D = shell.data;
app.before(shell.subtitle);
const byHanzi = new Map(Object.values(D.words).map(w => [w.hanzi, w]));

let g = null;       // the game in progress
let field = null;
let fontsReady = null;

renderHome();

// play-testing hook: open scope/?debug to poke at the game from the console
if (new URLSearchParams(location.search).has('debug')) window.__scope = { get g() { return g; }, get field() { return field; }, shoot: (x, y) => shoot(x, y) };

// ---------------------------------------------------------------- prefs

function prefs() {
  return { controls: 'sniper', sound: true, pool: 'unlocked', seenHowTo: false, ...P.read(PREF_KEY, {}) };
}
function savePrefs(p) { P.write(PREF_KEY, p); }

// ---------------------------------------------------------------- sound + haptics

let audio = null;
function initAudio() {
  if (audio || !prefs().sound) return;
  try { audio = new (window.AudioContext || window.webkitAudioContext)(); } catch { audio = null; }
}
// hit sound: rises one semitone per hit in a row (from the 2nd), up to an octave;
// a quick sparkle arpeggio at 3 and 6 in a row, then every other hit from 10 (10, 12, 14…)
function hitSound(streak) {
  if (!audio || !prefs().sound) return;
  const up = Math.pow(2, Math.min(Math.max(streak - 1, 0), 12) / 12);
  sfx('pop', up);
  if (streak === 3 || streak === 6 || (streak >= 10 && streak % 2 === 0)) {
    [1, 1.25, 1.5, 2].forEach((m, i) => setTimeout(() => sfx('chime', up * m), 70 + i * 60));
  }
}

function sfx(name, pitch = 1) {
  if (!audio || !prefs().sound) return;
  if (audio.state === 'suspended') audio.resume();
  const t = audio.currentTime;
  const o = audio.createOscillator();
  const v = audio.createGain();
  o.connect(v); v.connect(audio.destination);
  const env = (peak, dur) => { v.gain.setValueAtTime(peak, t); v.gain.exponentialRampToValueAtTime(0.0001, t + dur); o.start(t); o.stop(t + dur); };
  if (name === 'pew') { o.type = 'square'; o.frequency.setValueAtTime(900, t); o.frequency.exponentialRampToValueAtTime(260, t + 0.09); env(0.05, 0.1); }
  else if (name === 'pop') { o.type = 'sine'; o.frequency.setValueAtTime(520 * pitch, t); o.frequency.exponentialRampToValueAtTime(1400 * pitch, t + 0.12); env(0.18, 0.16); }
  else if (name === 'chime') { o.type = 'triangle'; o.frequency.setValueAtTime(880 * pitch, t); env(0.08, 0.18); }
  else if (name === 'boing') { o.type = 'triangle'; o.frequency.setValueAtTime(240, t); o.frequency.exponentialRampToValueAtTime(90, t + 0.35); env(0.2, 0.4); }
  else if (name === 'tick') { o.type = 'sine'; o.frequency.setValueAtTime(880, t); env(0.12, 0.08); }
  else if (name === 'go') { o.type = 'sine'; o.frequency.setValueAtTime(1320, t); env(0.14, 0.2); }
  else if (name === 'end') { o.type = 'sine'; o.frequency.setValueAtTime(660, t); o.frequency.setValueAtTime(990, t + 0.12); env(0.14, 0.35); }
}
const buzz = pattern => {
  if (navigator.userActivation && !navigator.userActivation.hasBeenActive) return;
  try { navigator.vibrate?.(pattern); } catch { /* not supported */ }
};

// ---------------------------------------------------------------- home

function poolWords() {
  const s = P.settings();
  return E.poolIds(D, s.stage, prefs().pool).map(id => D.words[id]);
}

function poolLabel() {
  const s = P.settings();
  const p = prefs().pool;
  const stages = Object.keys(D.byStage).map(Number).sort((a, b) => a - b);
  const range = p === 'all' ? `stages ${stages[0]}–${stages[stages.length - 1]}`
    : p === 'current' ? `stage ${s.stage}`
    : s.stage === 1 ? 'stage 1' : `stages 1–${s.stage}`;
  const words = poolWords();
  const hard = words.filter(w => P.state(w.id).box === 1).length;
  return `pool: ${range} · ${words.length} words${hard ? ` · ${hard} hard` : ''}`;
}

function clock(secs) { return `${Math.floor(secs / 60)}:${String(secs % 60).padStart(2, '0')}`; }

function renderHome() {
  shell.setMode('');
  document.body.classList.remove('playing');
  const m = P.meta();
  const pr = prefs();
  const bm = m.bests['scope-mission'];
  const bb = m.bests['scope-blitz'];
  app.innerHTML = `
    <p class="pool-line">${esc(poolLabel())}</p>
    <div class="mode-list">
      <button class="row-btn mode-btn primary" data-mode="mission">
        <span class="play">▶</span><span class="name">Mission</span><span class="count">10 targets</span>
        <span class="best">${bm == null ? '' : `${bm} ${E.rankFor(bm)}`}</span>
      </button>
      <button class="row-btn mode-btn" data-mode="blitz">
        <span class="play">▶</span><span class="name">Blitz</span><span class="count">${clock(SCOPE.BLITZ_SECONDS)}</span>
        <span class="best">${bb == null ? '' : `${bb.toLocaleString()}`}</span>
      </button>
    </div>
    <div class="opts">
      <button class="opt-chip" data-pref="controls">controls: <b>${pr.controls === 'sniper' ? 'sniper' : 'quick-tap'}</b></button>
      <button class="opt-chip" data-pref="sound">sound: <b>${pr.sound ? 'on' : 'off'}</b></button>
      <button class="opt-chip" data-pref="pool">words: <b>${{ unlocked: 'my stages', all: 'all stages', current: 'this stage' }[pr.pool]}</b></button>
    </div>
    <p class="note">Read the pinyin, find the matching characters, take the shot.<br>Wrong shots spook the crowd.</p>
    <button class="link-btn" data-act="howto">how to play</button>`;
  app.querySelectorAll('[data-mode]').forEach(b => b.addEventListener('click', () => start(b.dataset.mode)));
  app.querySelectorAll('[data-pref]').forEach(b => b.addEventListener('click', () => {
    const p = prefs();
    const k = b.dataset.pref;
    if (k === 'controls') p.controls = p.controls === 'sniper' ? 'tap' : 'sniper';
    if (k === 'sound') p.sound = !p.sound;
    if (k === 'pool') p.pool = { unlocked: 'all', all: 'current', current: 'unlocked' }[p.pool];
    savePrefs(p);
    renderHome();
  }));
  app.querySelector('[data-act=howto]').addEventListener('click', () => howTo());
}

function howTo(onDone) {
  const sniper = prefs().controls === 'sniper';
  modal({
    title: 'How to play',
    body: `<ol class="howto">
      <li>The top of the screen shows a word in <b>pinyin</b>.</li>
      <li>Find the person whose card shows the <b>matching characters</b>.</li>
      <li>${sniper ? '<b>Drag</b> anywhere to move the scope (it sits above your finger), then tap <b>FIRE</b>.' : '<b>Tap</b> the person to shoot.'}</li>
      <li>Wrong shots and misses <b>spook the crowd</b>: everyone runs faster for a few seconds.</li>
    </ol>`,
    actions: [{ label: 'Got it', kind: 'primary', onClick: () => { const p = prefs(); p.seenHowTo = true; savePrefs(p); onDone?.(); } }],
    dismissible: false,
  });
}

// ---------------------------------------------------------------- start

async function start(mode) {
  initAudio();
  if (!prefs().seenHowTo) { howTo(() => start(mode)); return; }
  const pool = poolWords();
  if (!pool.length) return;
  const s = P.settings();
  const states = P.states();
  const ids = pool.map(w => w.id);

  g = {
    mode,
    runId: P.newRunId(),
    pool,
    targets: [],
    cur: null,
    idx: -1,
    score: 0,
    found: 0,
    streak: 0,
    bestStreak: 0,
    strays: 0,
    misses: [],
    lockUntil: 0,
    paused: false,
    started: false,
    ended: false,
    level: 1,
    figures: SCOPE.FIGURES_START,
    timeLeft: SCOPE.BLITZ_SECONDS * 1000,
    startT: Date.now(),
  };
  if (mode === 'mission') {
    g.list = E.pickMission({ ids, currentIds: D.byStage[s.stage] || [], states, today: P.dayNumber() });
  } else {
    g.next = E.blitzPicker({ ids, states });
  }
  shell.setMode(mode);
  renderPlay();

  // wait for the character font so cards never flash in a fallback font
  if (!fontsReady) {
    const text = [...new Set(Object.values(D.words).map(w => w.hanzi).join(''))].join('');
    fontsReady = Promise.race([
      document.fonts ? document.fonts.load('48px "Noto Sans SC"', text).catch(() => {}) : Promise.resolve(),
      new Promise(r => setTimeout(r, 2500)),
    ]);
  }
  await fontsReady;
  if (!g) return;
  // a crowd of random pool words walks around during the countdown
  const warm = E.fieldWords(pool[Math.floor(Math.random() * pool.length)], pool, g.figures).map(w => ({ ...w, isTarget: false }));
  field.setWords(warm);
  field.start();
  countdown(3);
}

function countdown(n) {
  if (!g) return;
  const hud = document.getElementById('hudPy');
  if (g.paused) { g.resumeCountdown = () => countdown(n); return; }
  if (n === 0) {
    sfx('go');
    g.started = true;
    g.lastTick = performance.now();
    nextTarget();
    requestAnimationFrame(tick);
    return;
  }
  hud.textContent = n;
  hud.classList.add('count');
  sfx('tick');
  setTimeout(() => countdown(n - 1), 700);
}

// ---------------------------------------------------------------- play screen

function renderPlay() {
  document.body.classList.add('playing');
  app.innerHTML = `
    <div class="arena" id="play">
      <div class="hud-top">
        <button class="hud-btn" id="quitBtn" aria-label="Pause">✕</button>
        <span class="hud-mode">${g.mode}</span>
        <span class="hud-prog" id="hudProg"></span>
        <button class="hud-btn" id="muteBtn" aria-label="Sound">${prefs().sound ? '🔊' : '🔇'}</button>
      </div>
      <div class="hud-target">
        <span class="label">Target</span>
        <span class="py" id="hudPy">…</span>
        <div class="toast" id="toast"></div>
      </div>
      <div class="field-wrap">
        <canvas id="field" aria-label="Crowd. Find the matching characters."></canvas>
        <div class="level-flash" id="levelFlash"></div>
      </div>
      <div class="hud-bottom">
        <div class="stats">
          <div><span class="k">streak</span> <b id="hudStreak">0</b></div>
          <div><span class="k">score</span> <b id="hudScore">0</b></div>
        </div>
        <button class="fire" id="fireBtn" ${prefs().controls === 'tap' ? 'hidden' : ''}>FIRE</button>
      </div>
      <div class="compare-wrap" id="compare" hidden></div>
    </div>`;
  const canvas = document.getElementById('field');
  field?.stop();
  field = new Field(canvas, { reducedMotion, shockSpeed: SCOPE.SHOCK_SPEED, shockSeconds: SCOPE.SHOCK_SECONDS, zoom: SCOPE.SCOPE_ZOOM });
  field.scope.visible = prefs().controls === 'sniper';
  bindControls(canvas);
  document.getElementById('quitBtn').addEventListener('click', () => pause(true));
  document.getElementById('muteBtn').addEventListener('click', e => {
    const p = prefs(); p.sound = !p.sound; savePrefs(p);
    if (p.sound) initAudio();
    e.currentTarget.textContent = p.sound ? '🔊' : '🔇';
  });
  updateHud();
}

function bindControls(canvas) {
  const sniper = prefs().controls === 'sniper';
  const pos = e => { const r = canvas.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  let down = null;
  canvas.addEventListener('pointerdown', e => {
    e.preventDefault();
    canvas.setPointerCapture?.(e.pointerId);
    const [x, y] = pos(e);
    down = { x, y, t: performance.now() };
    if (sniper) { field.scope.x = x; field.scope.y = y - SCOPE.AIM_OFFSET_PX; field.clampScope(); }
  });
  canvas.addEventListener('pointermove', e => {
    if (!down || !sniper) return;
    const [x, y] = pos(e);
    field.scope.x = x; field.scope.y = y - SCOPE.AIM_OFFSET_PX; field.clampScope();
  });
  canvas.addEventListener('pointerup', e => {
    if (!down) return;
    const [x, y] = pos(e);
    const moved = Math.hypot(x - down.x, y - down.y);
    down = null;
    if (!sniper && moved < 14) shoot(x, y);
  });
  canvas.addEventListener('pointercancel', () => { down = null; });
  document.getElementById('fireBtn').addEventListener('pointerdown', e => {
    e.preventDefault();
    shoot(field.scope.x, field.scope.y);
  });
}

function updateHud() {
  if (!g) return;
  const prog = document.getElementById('hudProg');
  if (!prog) return;
  if (g.mode === 'mission') prog.textContent = `${Math.min(g.idx + 1, SCOPE.MISSION_TARGETS)} / ${g.list.length}`;
  else {
    const s = Math.max(0, Math.ceil(g.timeLeft / 1000));
    prog.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    prog.classList.toggle('low', s <= 10);
  }
  const mult = g.mode === 'blitz' ? E.multiplier(g.streak) : 1;
  document.getElementById('hudStreak').textContent = `${g.streak}${mult > 1 ? ` ×${mult}` : ''}`;
  document.getElementById('hudScore').textContent = g.mode === 'mission' ? missionScore() : g.score.toLocaleString();
}

function missionScore() {
  const done = g.targets.filter(t => t.points != null);
  return done.length ? Math.round(done.reduce((a, t) => a + t.points, 0) / done.length) : 0;
}

// ---------------------------------------------------------------- targets

function nextTarget() {
  if (!g || g.ended) return;
  let id;
  if (g.mode === 'mission') {
    g.idx++;
    if (g.idx >= g.list.length) { finish(); return; }
    id = g.list[g.idx];
  } else {
    g.idx++;
    id = g.next();
  }
  const word = D.words[id];
  g.cur = { id, word, shots: 0, wrong: 0, strays: 0, assisted: false, firstOk: null, firstMs: null, points: null, shownAt: performance.now(), timingInvalid: false };
  g.targets.push(g.cur);
  field.setWords(E.fieldWords(word, g.pool, g.figures));
  const hud = document.getElementById('hudPy');
  hud.classList.remove('count');
  hud.textContent = displayPinyin(word.pinyin);
  hud.classList.remove('pop'); void hud.offsetWidth; hud.classList.add('pop');
  updateHud();
}

// Blitz clock and ramp
function tick(now) {
  if (!g || g.ended) return;
  const dt = now - g.lastTick;
  g.lastTick = now;
  if (g.mode === 'blitz' && !g.paused && g.started) {
    g.timeLeft -= dt;
    const elapsed = SCOPE.BLITZ_SECONDS * 1000 - g.timeLeft;
    const level = 1 + Math.floor(elapsed / (SCOPE.RAMP_EVERY_S * 1000));
    if (level !== g.level && g.timeLeft > 0) {
      g.level = level;
      g.figures = Math.min(SCOPE.FIGURES_MAX, SCOPE.FIGURES_START + level - 1);
      field.setLevelSpeed(1 + SCOPE.RAMP_SPEED * (level - 1));
      flashLevel(level);
    }
    if (g.timeLeft <= 0) { g.timeLeft = 0; updateHud(); finish(); return; }
    updateHud();
  }
  requestAnimationFrame(tick);
}

function flashLevel(level) {
  const el = document.getElementById('levelFlash');
  if (!el) return;
  el.textContent = `LEVEL ${level}`;
  el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
}

// ---------------------------------------------------------------- shooting

function shoot(x, y) {
  if (!g || !g.started || g.paused || g.ended || g.betweenTargets) return;
  const now = performance.now();
  if (now < g.lockUntil) return;
  if (!document.getElementById('compare').hidden) return;
  sfx('pew');
  const t = g.cur;
  const f = field.hitTest(x, y);

  if (!f) { // stray shot
    g.strays++;
    t.strays++;
    g.lockUntil = now + SCOPE.RECHAMBER_MS;
    field.stray(x, y);
    field.shock();
    sfx('boing');
    buzz([30, 40, 30]);
    breakStreak(x, y);
    if (g.mode === 'blitz') {
      g.score = Math.max(0, g.score + SCOPE.BLITZ_STRAY);
      field.floatText(x, y - 10, `${SCOPE.BLITZ_STRAY}`, '#ff6b6b');
    } else {
      field.floatText(x, y - 10, 'miss', '#ff6b6b');
    }
    updateHud();
    return;
  }

  const w = field.wordOf(f);
  const first = t.shots === 0;
  const ms = t.timingInvalid ? null : Math.round(now - t.shownAt);
  t.shots++;
  P.logAttempt({
    w: t.id, g: 'scope', d: 'p2h', ok: !!w.isTarget, idk: false, ms,
    run: g.runId, counted: g.mode === 'mission' && first, t: Date.now(), a: w.hanzi, mode: g.mode,
  });
  const g2 = field.geom(f);

  if (w.isTarget) {
    if (first) { t.firstOk = true; t.firstMs = ms; }
    // a streak is clean shooting: first-shot hits with no misses in between
    // (wrong and stray shots already reset it)
    g.streak = first ? g.streak + 1 : 0;
    g.bestStreak = Math.max(g.bestStreak, g.streak);
    let pts;
    if (g.mode === 'mission') {
      pts = E.missionTargetPoints({ wrong: t.wrong, ms: first ? ms : null, assisted: t.assisted, strays: t.strays });
      t.points = pts;
    } else {
      g.found++;
      pts = E.blitzHitPoints(ms, g.streak);
      g.score += pts;
    }
    const at = field.hit(f, g.streak);
    field.floatText(at.x, at.top - 14, `+${pts}`);
    if (g.streak >= 3) field.streakBanner(at.x, at.y, g.streak, streakLabel(g.streak));
    hitSound(g.streak);
    buzz(g.streak >= 3 ? [15, 30, 15] : 15);
    updateHud();
    if (g.streak >= 2) bumpStreak();
    g.betweenTargets = true;
    setTimeout(() => { if (!g) return; g.betweenTargets = false; nextTarget(); }, g.mode === 'mission' ? 750 : 280);
    return;
  }

  // wrong figure
  if (first) t.firstOk = false;
  t.wrong++;
  g.misses.push({ w: t.id, shot: w.hanzi });
  g.lockUntil = now + SCOPE.RECHAMBER_MS;
  breakStreak(f.x, g2.cardTop);
  field.wrong(f);
  field.shock();
  sfx('boing');
  buzz([30, 40, 30]);
  if (g.mode === 'blitz') {
    g.score = Math.max(0, g.score + SCOPE.BLITZ_WRONG);
    field.floatText(f.x, g2.cardTop - 8, `${SCOPE.BLITZ_WRONG}`, '#ff6b6b');
    toast(`${w.hanzi} ≠ ${t.word.hanzi}`);
  } else {
    if (t.wrong >= SCOPE.ASSIST_AFTER_WRONG) { t.assisted = true; field.assistTarget(); }
    showCompare(w, t.word);
  }
  updateHud();
}

function streakLabel(streak) {
  const word = { 3: 'NICE!', 6: 'ON FIRE!', 10: 'UNSTOPPABLE!' }[streak] || '';
  const mult = g.mode === 'blitz' ? E.multiplier(streak) : 1;
  const bonus = mult > 1 && E.multiplier(streak - 1) !== mult ? `×${mult}` : '';
  return [word, bonus].filter(Boolean).join(' · ');
}

function breakStreak(x, y) {
  if (g.streak >= 3) field.streakEnded(x, y, g.streak);
  g.streak = 0;
}

function bumpStreak() {
  const el = document.getElementById('hudStreak');
  if (!el) return;
  el.classList.remove('bump'); void el.offsetWidth; el.classList.add('bump');
}

function toast(text) {
  const el = document.getElementById('toast');
  if (!el) return;
  el.textContent = text;
  el.classList.remove('show'); void el.offsetWidth; el.classList.add('show');
}

// ---------------------------------------------------------------- compare card

const plain = p => displayPinyin(p || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[\s']/g, '').toLowerCase();

function compareBody(shotHanzi, target) {
  const shot = byHanzi.get(shotHanzi) || { hanzi: shotHanzi };
  const line = (k, w, cls) => `<div class="cmp-row ${cls}">
      <span class="k">${k}</span><span class="han">${esc(w.hanzi)}</span>
      <span class="py">${w.pinyin ? esc(displayPinyin(w.pinyin)) : ''}</span>
      <span class="en">${esc(w.english || '')}</span></div>`;
  let hint = '';
  if (shot.pinyin && plain(shot.pinyin) === plain(target.pinyin)) {
    hint = displayPinyin(shot.pinyin) === displayPinyin(target.pinyin)
      ? `Both are ${esc(displayPinyin(target.pinyin))}. Look closely at the characters.`
      : 'Same sound, different tone. Check the tone marks.';
  }
  return `${line('you shot', shot, 'bad')}${line('target', target, 'good')}${hint ? `<p class="cmp-hint">${hint}</p>` : ''}`;
}

function showCompare(shotWord, target) {
  const el = document.getElementById('compare');
  el.innerHTML = `<div class="compare">${compareBody(shotWord.hanzi, target)}
    <p class="cmp-tap">${g.cur.assisted ? 'Look for the glowing card. ' : ''}Tap to keep hunting</p></div>`;
  el.hidden = false;
  const close = e => { e?.preventDefault(); el.hidden = true; el.removeEventListener('pointerdown', close); };
  setTimeout(() => el.addEventListener('pointerdown', close), 250);
}

// ---------------------------------------------------------------- pause

document.addEventListener('visibilitychange', () => { if (document.hidden && g && !g.ended) pause(false); });

function pause(fromButton) {
  if (!g || g.ended || g.paused) return;
  g.paused = true;
  field.paused = true;
  if (g.cur) g.cur.timingInvalid = true;
  modal({
    title: 'Paused',
    body: `<p>${g.mode === 'blitz' ? `${Math.ceil(g.timeLeft / 1000)} seconds left.` : `Target ${Math.max(1, g.idx + 1)} of ${g.list.length}.`}</p>
           <p class="note">Quitting ends the run with no score.${g.mode === 'mission' && g.targets.length ? ' Shots already taken still count toward your boxes.' : ''}</p>`,
    dismissible: false,
    actions: [
      { label: 'Quit', kind: 'danger', onClick: () => quit() },
      { label: 'Resume', kind: 'primary', onClick: () => resume() },
    ],
  });
}

function resume() {
  if (!g) return;
  g.paused = false;
  field.paused = false;
  g.lastTick = performance.now();
  if (g.resumeCountdown) { const f = g.resumeCountdown; g.resumeCountdown = null; f(); }
}

function quit() {
  if (g) g.ended = true;
  g = null;
  field?.stop();
  field = null;
  renderHome();
}

// ---------------------------------------------------------------- finish

function finish() {
  if (!g || g.ended) return;
  g.ended = true;
  sfx('end');
  const run = g;
  // the Blitz target on screen at time-up only counts if he shot at it
  const targets = run.targets.filter(t => t.shots > 0 || run.mode === 'mission');
  const ax = E.axes(targets, run.strays, run.mode, run.bestStreak);
  const score = run.mode === 'mission' ? missionScore() : run.score;
  const rank = run.mode === 'mission' ? E.rankFor(score) : E.blitzRank(run.found);
  const seen = new Set();
  const misses = run.misses.filter(m => { const k = m.w + m.shot; if (seen.has(k)) return false; seen.add(k); return true; });
  const rec = {
    mode: run.mode, score, rank, found: run.found,
    accuracy: ax.accuracy, speed: ax.speed, streak: ax.streak, focus: ax.focus,
    longest: ax.longest, avgMs: ax.avgMs, strays: run.strays,
    firstHits: targets.filter(t => t.firstOk).length, targets: targets.length,
    durationSec: Math.round((Date.now() - run.startT) / 1000),
    misses: misses.slice(0, 20),
  };
  const { isBest, prevBest, streakBest, prevStreak } = P.recordScopeRun(rec);
  P.maybeCompact();
  B.buildReport(D, { game: 'scope' }).then(r => B.autoSend(r.fields)).catch(e => console.warn('backup failed', e));
  setTimeout(() => {
    field?.stop();
    field = null;
    g = null;
    renderResults(rec, isBest && prevBest != null, streakBest && prevStreak != null && rec.longest >= 3);
  }, run.mode === 'blitz' ? 600 : 500);
}

function renderResults(rec, newBest, newBestStreak) {
  document.body.classList.remove('playing');
  shell.setMode(rec.mode);
  const secs = ms => (ms == null ? '–' : (ms / 1000).toFixed(1));
  const r = v => E.rankFor(v);
  const row = (ico, name, detail, pts) => `
    <div class="row"><span class="ico">${ico}</span><span>${name}</span><span class="detail">${detail}</span><span class="pts">${pts}</span><span class="rk">${r(pts)}</span></div>`;
  const blitz = rec.mode === 'blitz';
  app.innerHTML = `
    <div class="score-head"><span class="label">${rec.mode} run</span></div>
    <div class="big"><span class="num">${blitz ? rec.found : rec.score}</span><span class="rank">${rec.rank}</span></div>
    ${blitz ? `<div class="score-sub">words found · ${rec.score.toLocaleString()} pts</div>` : ''}
    ${newBest ? '<div class="new-best">NEW BEST</div>' : ''}
    ${newBestStreak ? `<div class="new-best">NEW BEST STREAK · ${rec.longest} IN A ROW</div>` : ''}
    ${newBest || newBestStreak ? '' : '<div style="height:10px"></div>'}
    ${radar({ Accuracy: rec.accuracy, Speed: rec.speed, Focus: rec.focus, Streak: rec.streak })}
    <div class="rows">
      ${row('🎯', 'Accuracy', `${rec.firstHits}/${rec.targets} first shot`, rec.accuracy)}
      ${row('⚡', 'Speed', `${secs(rec.avgMs)} s avg`, rec.speed)}
      ${row('🔗', 'Streak', `longest ${rec.longest}`, rec.streak)}
      ${row('🧘', 'Focus', `${rec.strays} stray shot${rec.strays === 1 ? '' : 's'}`, rec.focus)}
    </div>
    ${rec.misses.length ? `
      <div class="label miss-label">Missed · tap to compare</div>
      <div class="chips miss-chips">${rec.misses.map((m, i) => `<button class="chip" data-miss="${i}">${esc(D.words[m.w].hanzi)}<span class="shot">shot ${esc(m.shot)}</span></button>`).join('')}</div>`
      : '<p class="note">No wrong shots. Clean run!</p>'}
    <div class="btn-row end-btns">
      <button class="btn" data-act="share">Share</button>
      <button class="btn primary" data-act="again">Play again</button>
    </div>
    <button class="link-btn" data-act="home">back to Scope &amp; Strike</button>`;
  window.scrollTo(0, 0);
  app.querySelectorAll('[data-miss]').forEach(b => b.addEventListener('click', () => {
    const m = rec.misses[Number(b.dataset.miss)];
    modal({ title: 'Compare', body: `<div class="compare flat">${compareBody(m.shot, D.words[m.w])}</div>`, actions: [{ label: 'OK', kind: 'primary' }] });
  }));
  app.querySelector('[data-act=share]').addEventListener('click', () => shell.share());
  app.querySelector('[data-act=again]').addEventListener('click', () => start(rec.mode));
  app.querySelector('[data-act=home]').addEventListener('click', () => renderHome());
}
