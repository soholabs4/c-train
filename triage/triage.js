// Hanzi Triage: screens and run flow. Rules live in engine.js and
// ../shared/progress.js; see scratchpad/design-hanzi-triage.md.

import { initShell, modal, esc, restoreFromText, confirmRestore } from '../shared/shell.js';
import * as P from '../shared/progress.js';
import * as B from '../shared/backup.js';
import { CONFIG } from '../shared/config.js';
import { unlockedIds, stageHasWords, lastPlayableStage } from '../shared/data.js';
import { displayPinyin, shuffle } from '../shared/decoys.js';
import * as E from './engine.js';

const app = document.getElementById('app');
const SETS = 3; // Sight, Sound, Rematch
const ASK = { sight: 'what does it mean?', sound: 'how is it said?', p2h: 'which characters?' };

let run = null;

const word = id => D.words[id];
const rankFor = B.rankFor;
const secs = ms => (ms == null ? '–' : (ms / 1000).toFixed(1));

const shell = await initShell({ current: 'triage', title: 'Hanzi Triage', mode: '', onTitleLongPress: openParentGate });
const D = shell.data;
app.before(shell.subtitle);

document.addEventListener('visibilitychange', () => {
  if (document.hidden && run && run.q && !run.answered) run.timingInvalid = true;
});
window.addEventListener('hashchange', route);
route();

function route() {
  if (run) {
    if (location.hash === '#boxes') confirmQuit(() => renderBoxes());
    return;
  }
  if (location.hash === '#boxes') renderBoxes();
  else renderHome();
}

function goHome() {
  if (location.hash) history.replaceState(null, '', location.pathname);
  renderHome();
}

function show(html) {
  app.innerHTML = html;
  window.scrollTo(0, 0);
}

// ---------------------------------------------------------------- home

function renderHome() {
  shell.setMode('');
  const s = P.settings();
  const stage = D.stages.find(x => x.stage === s.stage) || D.stages[0];
  const ids = unlockedIds(D, s.stage);
  const cur = D.byStage[s.stage] || [];
  const unseenAll = ids.filter(id => !P.state(id).box).length;
  const unseenCur = cur.filter(id => !P.state(id).box).length;
  const due = ids.filter(id => P.isDue(P.state(id))).length;
  const counts = P.boxCounts(ids);
  const anySeen = ids.length - counts[0] > 0;
  const suggest = unseenCur > 0 || !anySeen ? 'placement' : 'practice';
  const m = P.meta();
  const bests = Object.values(m.bests);
  const best = bests.length ? Math.max(...bests) : null;
  const placedGood = cur.filter(id => P.state(id).box >= 2).length;
  const stageDone = cur.length && placedGood / cur.length >= CONFIG.UNLOCK_THRESHOLD;

  let banner = '';
  if (!P.storageIsPersistent()) banner = `<div class="banner muted">Private browsing: progress on this phone won't be saved.</div>`;
  else if (stageDone && s.stage < D.stages.length && !stageHasWords(D, s.stage + 1)) banner = `<div class="banner muted">Stage ${s.stage} mastered. Stage ${s.stage + 1} words are coming soon, so keep practicing.</div>`;

  show(`
    ${banner}
    <div class="stage-head">
      <span class="label">Stage ${s.stage} of ${D.stages.length}</span>
      <span class="stage-title">${esc(stage.title)}</span>
    </div>
    <div class="mode-list">
      <button class="row-btn mode-btn ${suggest === 'placement' ? 'primary' : ''}" data-mode="placement" ${unseenAll ? '' : 'disabled'}>
        <span class="play">▶</span><span class="name">Placement</span><span class="count">${unseenAll ? `${unseenAll} words left` : 'all placed'}</span>
      </button>
      <button class="row-btn mode-btn ${suggest === 'practice' ? 'primary' : ''}" data-mode="practice" ${anySeen ? '' : 'disabled'}>
        <span class="play">▶</span><span class="name">Practice</span><span class="count">${anySeen ? `${due} due` : 'place words first'}</span>
      </button>
    </div>
    <div class="boxes">
      <button class="b1" data-go="boxes"><span class="label">Hard</span><span class="n">${counts[1]}</span></button>
      <button class="b2" data-go="boxes"><span class="label">Medium</span><span class="n">${counts[2]}</span></button>
      <button class="b3" data-go="boxes"><span class="label">Easy</span><span class="n">${counts[3]}</span></button>
    </div>
    <p class="note">${SETS} sets · ${CONFIG.QUESTIONS_PER_SET} questions · ~5 min</p>
    <div class="meta-line">
      <span>BEST <b>${best == null ? '–' : `${best} ${rankFor(best)}`}</b></span>
      <span>STREAK <b>${P.streakDays()} day${P.streakDays() === 1 ? '' : 's'}</b></span>
    </div>`);

  app.querySelectorAll('[data-mode]').forEach(b => b.addEventListener('click', () => startRun(b.dataset.mode)));
  app.querySelectorAll('[data-go=boxes]').forEach(b => b.addEventListener('click', () => { location.hash = '#boxes'; }));
}

// ---------------------------------------------------------------- run

function startRun(mode) {
  const s = P.settings();
  const ids = unlockedIds(D, s.stage);
  const cards = E.pickCards({
    mode, ids, currentIds: D.byStage[s.stage] || [], states: P.states(), today: P.dayNumber(),
  });
  if (!cards.length) return;
  run = {
    id: P.newRunId(),
    mode,
    cards,
    pool: ids.map(word),
    before: Object.fromEntries(cards.map(id => [id, { ...P.state(id) }])),
    startT: Date.now(),
    setIdx: 0,
    qIdx: 0,
    slips: [],
    sets: [
      { items: shuffle(cards).map(w => ({ w, dir: 'sight' })), results: [] },
      { items: shuffle(cards).map(w => ({ w, dir: 'sound' })), results: [] },
    ],
  };
  shell.setMode(mode);
  renderQuestion();
}

function renderQuestion() {
  const set = run.sets[run.setIdx];
  const item = set.items[run.qIdx];
  const q = E.buildQuestion(word(item.w), item.dir, run.pool);
  run.q = q;
  run.answered = false;
  run.timingInvalid = document.hidden;
  const long = [...q.prompt].length > 2;
  const optClass = q.optKind === 'han' ? 'han-opt' : q.optKind === 'py' ? 'py-opt' : '';

  show(`
    <div class="q-head">
      <span class="label">Set ${run.setIdx + 1} / ${SETS} · ${E.SET_NAMES[run.setIdx]}</span>
      <span class="label">${run.qIdx + 1} / ${set.items.length}</span>
      <button class="q-quit" aria-label="Quit run">✕</button>
    </div>
    <div class="q-progress"><i style="width:${(run.qIdx / set.items.length) * 100}%"></i></div>
    <div class="q-timer"><i></i></div>
    <div class="prompt" id="prompt">
      ${q.promptKind === 'han' ? `<div class="han ${long ? 'long' : ''}">${esc(q.prompt)}</div>` : `<div class="py">${esc(q.prompt)}</div>`}
      <div class="ask">${ASK[q.dir]}</div>
    </div>
    <div class="options">
      ${q.options.map((o, i) => `<button class="opt ${optClass}" data-i="${i}">${esc(o.label)}</button>`).join('')}
    </div>
    <button class="idk" data-i="idk">I don't know</button>
    <div id="reveal"></div>`);

  app.querySelector('.q-quit').addEventListener('click', () => confirmQuit());
  app.querySelectorAll('[data-i]').forEach(b => b.addEventListener('click', () => answer(b.dataset.i)));
  requestAnimationFrame(() => { run.qStart = performance.now(); });
}

function answer(choice) {
  if (!run || run.answered) return;
  run.answered = true;
  const q = run.q;
  const ms = run.timingInvalid || run.qStart == null ? null : Math.round(performance.now() - run.qStart);
  const idk = choice === 'idk';
  const opt = idk ? null : q.options[Number(choice)];
  const ok = !!(opt && opt.correct);
  const counted = run.setIdx < 2;
  P.logAttempt({ w: q.w, g: 'triage', d: q.dir, ok, idk, ms, run: run.id, set: run.setIdx + 1, counted, t: Date.now(), a: opt ? opt.label : null });
  const pts = E.points(ok, idk, ms);
  run.sets[run.setIdx].results.push({ w: q.w, dir: q.dir, ok, idk, ms, pts });
  if (q.dir === 'sound' && opt && !ok && counted) run.slips.push({ w: q.w, picked: opt.label });

  const buttons = [...app.querySelectorAll('.opt')];
  buttons.forEach(b => { b.disabled = true; });
  app.querySelector('.idk').disabled = true;
  const correctIdx = q.options.findIndex(o => o.correct);
  const timer = app.querySelector('.q-timer i');
  if (timer) timer.style.animationPlayState = 'paused';

  if (ok) {
    buttons[correctIdx].classList.add('good');
    const f = document.createElement('div');
    f.className = 'float-pts';
    f.textContent = `+${pts}`;
    app.querySelector('#prompt').appendChild(f);
    setTimeout(advance, CONFIG.CORRECT_ADVANCE_MS);
    return;
  }

  if (opt) buttons[Number(choice)].classList.add('bad');
  else app.querySelector('.idk').classList.add('bad');
  buttons[correctIdx].classList.add('good');
  if (navigator.vibrate) navigator.vibrate(60);
  const w = word(q.w);
  const reveal = app.querySelector('#reveal');
  reveal.innerHTML = `
    <div class="reveal">
      ${cardBack(w)}
      <div class="picked">${opt ? `you picked: <b>${esc(opt.label)}</b> ✕` : 'you tapped I don\'t know'}</div>
    </div>
    <button class="btn primary next-btn">Next →</button>`;
  reveal.querySelector('.next-btn').addEventListener('click', advance);
  reveal.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

function cardBack(w) {
  return `
    <div class="han">${esc(w.hanzi)}</div>
    <div class="py">${esc(displayPinyin(w.pinyin))}</div>
    <div class="en">${esc(w.english)}</div>
    ${w.phrase ? `<div class="phrase"><div class="han">${esc(w.phrase)}</div><div class="en">${esc(w.phrase_english || '')}</div></div>` : ''}`;
}

function advance() {
  if (!run) return;
  run.qIdx += 1;
  const set = run.sets[run.setIdx];
  if (run.qIdx < set.items.length) return renderQuestion();
  if (run.setIdx === 1) {
    run.sets.push({ items: E.buildRematch(run.cards, run.sets[0].results, run.sets[1].results), results: [] });
  }
  if (run.setIdx < SETS - 1) renderSetSummary();
  else finishRun();
}

function renderSetSummary() {
  const s = E.summarizeSet(run.sets[run.setIdx].results);
  show(`
    <div class="score-head"><span class="label">Set ${run.setIdx + 1} · ${E.SET_NAMES[run.setIdx]}</span></div>
    <div class="big"><span class="num">${s.score}</span><span class="rank">${rankFor(s.score)}</span></div>
    <p class="score-sub">${s.correct} / ${s.total} correct · avg ${secs(s.avgMs)} s${s.idk ? ` · ${s.idk} don't-know` : ''}</p>
    <button class="btn primary" id="nextSet">Next set: ${E.SET_NAMES[run.setIdx + 1]} →</button>`);
  app.querySelector('#nextSet').addEventListener('click', () => {
    run.setIdx += 1;
    run.qIdx = 0;
    renderQuestion();
  });
}

function confirmQuit(after) {
  modal({
    title: 'Quit this run?',
    body: '<p>Answers so far still count toward your boxes, but the run won\'t get a score.</p>',
    actions: [
      { label: 'Keep playing', kind: 'primary', onClick: () => { if (location.hash === '#boxes') history.replaceState(null, '', location.pathname); } },
      { label: 'Quit', onClick: () => { run = null; if (after) after(); else goHome(); } },
    ],
  });
}

function checkUnlock() {
  const s = P.settings();
  if (!s.autoUnlock) return null;
  const cur = D.byStage[s.stage] || [];
  if (!cur.length) return null;
  const good = cur.filter(id => P.state(id).box >= 2).length;
  if (good / cur.length >= CONFIG.UNLOCK_THRESHOLD && stageHasWords(D, s.stage + 1)) {
    P.saveSettings({ stage: s.stage + 1 });
    return s.stage + 1;
  }
  return null;
}

function finishRun() {
  const [s1, s2, s3] = run.sets.map(s => E.summarizeSet(s.results));
  const speed = E.speedAxis([...run.sets[0].results, ...run.sets[1].results]);
  const score = Math.round((s1.score + s2.score + s3.score) / 3);
  P.invalidate();
  const moved = { up: [], down: [], placed: [] };
  for (const id of run.cards) {
    const b = run.before[id].box, a = P.state(id).box;
    if (b === 0 && a > 0) moved.placed.push(id);
    else if (a === 1 && b > 1) moved.down.push(id);
    else if (b > 0 && a > b) moved.up.push(id);
  }
  const rec = {
    mode: run.mode, score, sight: s1.score, sound: s2.score, speed, rematch: s3.score,
    durationSec: Math.round((Date.now() - run.startT) / 1000),
    moved, slips: run.slips,
    sets: { s1, s2, s3, speedAvgMs: avgCorrectMs([...run.sets[0].results, ...run.sets[1].results]) },
  };
  const { isBest, prevBest } = P.recordRun(rec);
  const unlocked = checkUnlock();
  P.maybeCompact();
  B.buildReport(D).then(r => B.autoSend(r.fields)).catch(e => console.warn('backup failed', e));
  run = null;
  renderResults(rec, isBest && prevBest != null, unlocked);
}

function avgCorrectMs(results) {
  const t = results.filter(r => r.ok && r.ms != null);
  return t.length ? t.reduce((a, r) => a + r.ms, 0) / t.length : null;
}

function radar(values) {
  const cx = 180, cy = 150, R = 100;
  const axes = [
    { k: 'Sight', a: -90, lx: cx, ly: cy - R - 14, anchor: 'middle' },
    { k: 'Sound', a: 0, lx: cx + R + 12, ly: cy + 5, anchor: 'start' },
    { k: 'Speed', a: 90, lx: cx, ly: cy + R + 24, anchor: 'middle' },
    { k: 'Rematch', a: 180, lx: cx - R - 12, ly: cy + 5, anchor: 'end' },
  ];
  const pt = (a, r) => [cx + r * Math.cos(a * Math.PI / 180), cy + r * Math.sin(a * Math.PI / 180)];
  const ring = f => axes.map(x => pt(x.a, R * f).join(',')).join(' ');
  const data = axes.map(x => pt(x.a, R * Math.max(0.02, values[x.k] / 100)));
  return `<svg class="radar" viewBox="0 0 360 290" role="img" aria-label="Score radar">
    ${[0.25, 0.5, 0.75, 1].map(f => `<polygon points="${ring(f)}" fill="none" stroke="var(--line)" stroke-width="1"/>`).join('')}
    ${axes.map(x => { const [ex, ey] = pt(x.a, R); return `<line x1="${cx}" y1="${cy}" x2="${ex}" y2="${ey}" stroke="var(--line)"/>`; }).join('')}
    <polygon points="${data.map(p => p.join(',')).join(' ')}" fill="var(--accent-dim)" stroke="var(--accent)" stroke-width="2" stroke-linejoin="round"/>
    ${data.map(([x, y]) => `<circle cx="${x}" cy="${y}" r="4" fill="var(--accent)"/>`).join('')}
    ${axes.map(x => `<text x="${x.lx}" y="${x.ly}" text-anchor="${x.anchor}">${x.k}</text>`).join('')}
  </svg>`;
}

function renderResults(rec, newBest, unlocked) {
  shell.setMode(rec.mode);
  const { s1, s2, s3 } = rec.sets;
  const h = id => esc(word(id).hanzi);
  const movedBits = [];
  if (rec.moved.up.length) movedBits.push(`<span class="up">↑ ${rec.moved.up.length} up</span>`);
  if (rec.moved.down.length) movedBits.push(`<span class="down">↓ ${rec.moved.down.length} to hard</span>`);
  if (rec.moved.placed.length) movedBits.push(`+${rec.moved.placed.length} placed`);
  const row = (ico, name, detail, pts) => `
    <div class="row"><span class="ico">${ico}</span><span>${name}</span><span class="detail">${detail}</span><span class="pts">${pts}</span><span class="rk">${rankFor(pts)}</span></div>`;

  show(`
    ${unlocked ? `<div class="banner">Stage ${unlocked} unlocked</div>` : ''}
    <div class="score-head"><span class="label">${rec.mode} run</span></div>
    <div class="big"><span class="num">${rec.score}</span><span class="rank">${rankFor(rec.score)}</span></div>
    ${newBest ? '<div class="new-best">NEW BEST</div>' : '<div style="height:10px"></div>'}
    ${radar({ Sight: rec.sight, Sound: rec.sound, Speed: rec.speed, Rematch: rec.rematch })}
    <div class="rows">
      ${row('👁', 'Sight', `${s1.correct}/${s1.total} · ${secs(s1.avgMs)} s avg`, rec.sight)}
      ${row('🔊', 'Sound', `${s2.correct}/${s2.total} · ${rec.slips.length} tone slip${rec.slips.length === 1 ? '' : 's'}`, rec.sound)}
      ${row('⚡', 'Speed', `${secs(rec.sets.speedAvgMs)} s on correct`, rec.speed)}
      ${row('🔁', 'Rematch', `${s3.correct}/${s3.total} right`, rec.rematch)}
    </div>
    ${movedBits.length ? `<div class="moved">MOVED ${movedBits.join(' · ')}</div>` : ''}
    ${rec.moved.down.length ? `<p class="note">Back to hard: <span class="han">${rec.moved.down.map(h).join(' ')}</span></p>` : ''}
    <div class="btn-row" style="margin-top:14px">
      <button class="btn" id="shareRes">Share</button>
      <button class="btn primary" id="homeRes">Home</button>
    </div>`);
  app.querySelector('#shareRes').addEventListener('click', () => shell.share());
  app.querySelector('#homeRes').addEventListener('click', goHome);
}

// ---------------------------------------------------------------- boxes

function renderBoxes() {
  shell.setMode('boxes');
  const s = P.settings();
  const ids = unlockedIds(D, s.stage);
  const unseen = ids.filter(id => !P.state(id).box).length;
  const sec = (n, name, open) => {
    const list = ids.filter(id => P.state(id).box === n);
    return `<details class="box-sec b${n}" ${open ? 'open' : ''}>
      <summary><span>${name}</span><span class="n">${list.length}</span></summary>
      ${list.length
        ? `<div class="chips">${list.map(id => `<button class="chip" data-w="${id}">${esc(word(id).hanzi)}${P.state(id).lastWrong ? '<span class="dot"></span>' : ''}</button>`).join('')}</div>`
        : '<div class="empty">Nothing here yet.</div>'}
    </details>`;
  };
  show(`
    ${sec(1, 'Hard', true)}
    ${sec(2, 'Medium', false)}
    ${sec(3, 'Easy', false)}
    <p class="note">${unseen} word${unseen === 1 ? '' : 's'} not placed yet · red dot = missed last time</p>
    <button class="btn" id="back" style="margin-top:14px">← Back</button>`);
  app.querySelectorAll('.chip').forEach(c => c.addEventListener('click', () => {
    modal({ title: '', body: `<div class="reveal" style="margin:0">${cardBack(word(c.dataset.w))}</div>`, actions: [{ label: 'Close' }] });
  }));
  app.querySelector('#back').addEventListener('click', goHome);
}

// ---------------------------------------------------------------- parent

// Not security, just keeps settings from being changed by accident.
function pinHash(pin) {
  let h = 0x811c9dc5;
  for (const c of `ctrain:${pin}`) { h ^= c.charCodeAt(0); h = Math.imul(h, 0x01000193) >>> 0; }
  return h.toString(16);
}

function openParentGate() {
  if (run) return;
  if (navigator.vibrate) navigator.vibrate(20);
  const s = P.settings();
  if (!s.pinHash) return setPin(renderParent);
  modal({
    title: 'Parent panel',
    body: `<p>Enter the parent code.</p><input type="password" inputmode="numeric" maxlength="4" id="pin" autocomplete="off"><div class="error" id="err"></div>`,
    onOpen: el => el.querySelector('#pin').focus(),
    actions: [
      { label: 'Cancel' },
      {
        label: 'Open', kind: 'primary',
        onClick: el => {
          if (pinHash(el.querySelector('#pin').value) === P.settings().pinHash) { renderParent(); return true; }
          el.querySelector('#err').textContent = 'Wrong code.';
          return false;
        },
      },
    ],
  });
}

function setPin(then) {
  modal({
    title: 'Set a parent code',
    body: `<p>Choose a 4-digit code for the parent panel.</p>
      <input type="password" inputmode="numeric" maxlength="4" id="p1" placeholder="code" autocomplete="off" style="margin-bottom:8px">
      <input type="password" inputmode="numeric" maxlength="4" id="p2" placeholder="again" autocomplete="off">
      <div class="error" id="err"></div>`,
    onOpen: el => el.querySelector('#p1').focus(),
    actions: [
      { label: 'Cancel' },
      {
        label: 'Save', kind: 'primary',
        onClick: el => {
          const a = el.querySelector('#p1').value, b = el.querySelector('#p2').value;
          if (!/^\d{4}$/.test(a)) { el.querySelector('#err').textContent = 'Use exactly 4 digits.'; return false; }
          if (a !== b) { el.querySelector('#err').textContent = 'Codes don\'t match.'; return false; }
          P.saveSettings({ pinHash: pinHash(a) });
          if (then) then();
          return true;
        },
      },
    ],
  });
}

function fmtWhen(t) {
  return new Date(t).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
}

function renderParent() {
  shell.setMode('parent');
  const s = P.settings();
  const maxStage = lastPlayableStage(D);
  const stage = D.stages.find(x => x.stage === s.stage);
  const st = B.backupStatus();
  const m = P.meta();
  const backupText = !st.enabled ? 'Not set up (see README)' : st.pending ? 'Pending, will retry' : st.lastOkAt ? `Last sent ${fmtWhen(st.lastOkAt)}` : 'Nothing sent yet';

  show(`
    <div class="p-row ${s.deviceName ? '' : 'needs'}">
      <div><div class="k">Device name</div><div class="v">${s.deviceName ? esc(s.deviceName) : 'not set: name this device so backups are easy to tell apart'} · id ${esc(s.deviceId)}</div></div>
      <button class="toggle" data-act="name" style="padding:0 12px">${s.deviceName ? 'Edit' : 'Set'}</button>
    </div>
    <div class="p-row">
      <div><div class="k">Stage</div><div class="v">${esc(stage?.title || '')}</div></div>
      <div class="stepper"><button data-act="stage-" ${s.stage <= 1 ? 'disabled' : ''}>−</button><span>${s.stage}</span><button data-act="stage+" ${s.stage >= maxStage ? 'disabled' : ''}>+</button></div>
    </div>
    <div class="p-row">
      <div><div class="k">Auto-unlock</div><div class="v">next stage at ${Math.round(CONFIG.UNLOCK_THRESHOLD * 100)}% medium/easy</div></div>
      <button class="toggle ${s.autoUnlock ? 'on' : ''}" data-act="auto">${s.autoUnlock ? 'ON' : 'OFF'}</button>
    </div>

    <div class="label p-section">Backup</div>
    <div class="p-row"><div><div class="k">Auto-backup</div><div class="v">${esc(backupText)}</div></div></div>
    ${st.log.length ? `<div class="p-log">${st.log.map(e => `${fmtWhen(e.t)} · ${e.ok ? 'sent' : `failed: ${esc(e.error || '')}`}`).join('<br>')}</div>` : ''}
    ${m.restoredAt ? `<p class="p-log">Restored from a backup made ${fmtWhen(m.restoredAt)}</p>` : ''}
    <div class="p-actions" style="margin-top:8px">
      <button class="btn" data-act="backup" ${st.enabled ? '' : 'disabled'}>Back up now</button>
      <button class="btn" data-act="share">Send progress</button>
    </div>

    <div class="label p-section">Restore</div>
    <div class="p-actions">
      <button class="btn" data-act="paste">Restore from a report</button>
      <button class="btn" data-act="export">Export backup file</button>
      <button class="btn" data-act="import">Import backup file</button>
      <input type="file" id="importFile" accept=".json,.txt,application/json,text/plain" hidden>
    </div>

    <div class="label p-section">Reset</div>
    <div class="p-row">
      <select class="sel" id="resetStage">${D.stages.filter(x => stageHasWords(D, x.stage)).map(x => `<option value="${x.stage}">Stage ${x.stage}</option>`).join('')}</select>
      <button class="btn danger" data-act="reset" style="width:auto">Reset stage</button>
    </div>
    <div class="p-actions" style="margin-top:8px">
      <button class="btn" data-act="pin">Change parent code</button>
      <button class="btn primary" data-act="done">Done</button>
    </div>`);

  const on = (act, fn) => app.querySelector(`[data-act="${act}"]`)?.addEventListener('click', fn);
  on('name', () => modal({
    title: 'Device name',
    body: `<p>Shows in progress reports and the Google Sheet, e.g. "Leo's iPhone" or "Dad test".</p>
      <input type="text" id="dn" maxlength="${P.DEVICE_NAME_MAX}" value="${esc(s.deviceName)}" autocomplete="off" placeholder="e.g. Leo's iPhone">`,
    onOpen: el => { const i = el.querySelector('#dn'); i.focus(); i.select(); },
    actions: [
      { label: 'Cancel' },
      { label: 'Save', kind: 'primary', onClick: el => { P.setDeviceName(el.querySelector('#dn').value); renderParent(); } },
    ],
  }));
  on('stage-', () => { P.saveSettings({ stage: s.stage - 1 }); renderParent(); });
  on('stage+', () => { P.saveSettings({ stage: s.stage + 1 }); renderParent(); });
  on('auto', () => { P.saveSettings({ autoUnlock: !s.autoUnlock }); renderParent(); });
  on('backup', async () => { await B.backupNow(D); renderParent(); });
  on('share', () => shell.share());
  on('paste', () => modal({
    title: 'Restore from a report',
    body: '<p>Paste the whole progress message (or just the CT1… code).</p><textarea id="code" autocapitalize="off" autocorrect="off" spellcheck="false"></textarea>',
    onOpen: el => el.querySelector('#code').focus(),
    actions: [{ label: 'Cancel' }, { label: 'Continue', kind: 'primary', onClick: el => { restoreFromText(el.querySelector('#code').value); } }],
  }));
  on('export', exportFile);
  on('import', () => app.querySelector('#importFile').click());
  app.querySelector('#importFile').addEventListener('change', async e => {
    const file = e.target.files[0];
    if (!file) return;
    const text = await file.text();
    if (text.includes('CT1.')) return restoreFromText(text);
    try { confirmRestore(JSON.parse(text)); }
    catch { confirmRestore(null); }
  });
  on('reset', () => {
    const n = Number(app.querySelector('#resetStage').value);
    modal({
      title: `Reset stage ${n}?`,
      body: `<p>All ${(D.byStage[n] || []).length} words in stage ${n} go back to "not placed". Send a progress report first if you might want them back.</p>`,
      actions: [{ label: 'Cancel' }, { label: 'Reset', kind: 'danger', onClick: () => { P.resetWords(D.byStage[n] || []); renderParent(); } }],
    });
  });
  on('pin', () => setPin(renderParent));
  on('done', goHome);
}

async function exportFile() {
  const snap = P.snapshot();
  const name = `c-train-backup-${new Date().toISOString().slice(0, 10)}.json`;
  const file = new File([JSON.stringify(snap, null, 1)], name, { type: 'application/json' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) {
    try { await navigator.share({ files: [file] }); return; } catch (e) { if (e.name === 'AbortError') return; }
  }
  const a = document.createElement('a');
  a.href = URL.createObjectURL(file);
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
