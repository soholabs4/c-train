// C Train app shell: title bar, menu drawer, Send Progress, About,
// restore-link handling, and a small modal helper used by every game.

import { loadData, ROOT } from './data.js';
import * as P from './progress.js';
import * as B from './backup.js';

export const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const ICONS = {
  menu: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M4 7h16M4 12h16M4 17h16"/></svg>',
  share: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 15V4M7.5 8.5 12 4l4.5 4.5"/><path d="M5 13v5a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-5"/></svg>',
};

// --- modal ---

export function modal({ title, body, actions = [], onOpen, dismissible = true }) {
  const wrap = document.createElement('div');
  wrap.className = 'modal-wrap';
  wrap.innerHTML = `<div class="modal" role="dialog" aria-modal="true" aria-label="${esc(title)}">
    ${title ? `<h2>${esc(title)}</h2>` : ''}
    <div class="body">${body}</div>
    ${actions.length ? `<div class="btn-row">${actions.map((a, i) => `<button class="btn ${a.kind || ''}" data-i="${i}">${esc(a.label)}</button>`).join('')}</div>` : ''}
  </div>`;
  const close = () => wrap.remove();
  wrap.addEventListener('click', e => {
    if (e.target === wrap && dismissible) close();
    const b = e.target.closest('[data-i]');
    if (b) {
      const a = actions[Number(b.dataset.i)];
      const keepOpen = a.onClick && a.onClick(wrap, close) === false;
      if (!keepOpen) close();
    }
  });
  document.body.appendChild(wrap);
  if (onOpen) onOpen(wrap, close);
  return { el: wrap, close };
}

function fmtAgo(t) {
  if (!t) return 'never';
  const d = new Date(t);
  const time = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }).toLowerCase();
  if (P.dayNumber(t) === P.dayNumber()) return `today ${time}`;
  if (P.dayNumber(t) === P.dayNumber() - 1) return `yesterday ${time}`;
  return `${d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} ${time}`;
}

// --- shell ---

let dataPromise = null;
let currentGame = 'triage';
export function data() {
  if (!dataPromise) dataPromise = loadData();
  return dataPromise;
}

export async function initShell({ current = null, title = null, mode = '', onTitleLongPress = null } = {}) {
  if (current) currentGame = current;
  const d = await data();

  const bar = document.createElement('header');
  bar.className = 'topbar';
  bar.innerHTML = `
    <button class="icon-btn" id="menuBtn" aria-label="Open menu">${ICONS.menu}</button>
    <a class="brand" href="${ROOT.href}">C TRAIN</a>
    <button class="icon-btn" id="shareBtn" aria-label="Send progress">${ICONS.share}</button>`;
  document.body.prepend(bar);

  const scrim = document.createElement('div');
  scrim.className = 'scrim';
  const drawer = document.createElement('nav');
  drawer.className = 'drawer';
  drawer.setAttribute('aria-label', 'Menu');
  document.body.append(scrim, drawer);

  const renderDrawer = () => {
    const st = B.backupStatus();
    let foot = '', warn = false;
    if (!st.enabled) foot = 'auto-backup: not set up';
    else if (st.pending) { foot = 'backup pending (will retry)'; warn = true; }
    else foot = `last backup: ${fmtAgo(st.lastOkAt)}`;
    drawer.innerHTML = `
      <a class="brand" href="${ROOT.href}">C TRAIN</a>
      <div class="label">Games</div>
      ${d.games.map(g => g.status === 'live'
        ? `<a class="drawer-item ${g.id === current ? 'current' : ''}" href="${new URL(g.path, ROOT).href}"><span class="ico">▶</span>${esc(g.title)}<span class="tail">${g.id === current ? '●' : ''}</span></a>`
        : `<div class="drawer-item soon"><span class="ico">·</span>${esc(g.title)}<span class="tail">soon</span></div>`).join('')}
      <hr>
      <a class="drawer-item" href="${new URL('triage/#boxes', ROOT).href}"><span class="ico">▦</span>My Boxes</a>
      <button class="drawer-item" data-act="share"><span class="ico">⤴</span>Send Progress to Dad</button>
      <button class="drawer-item" data-act="about"><span class="ico">ⓘ</span>About</button>
      <div class="drawer-foot ${warn ? 'warn' : ''}">${esc(foot)}</div>`;
  };

  const openMenu = () => { renderDrawer(); document.body.classList.add('menu-open'); };
  const closeMenu = () => document.body.classList.remove('menu-open');
  bar.querySelector('#menuBtn').addEventListener('click', openMenu);
  scrim.addEventListener('click', closeMenu);
  drawer.addEventListener('click', e => {
    const act = e.target.closest('[data-act]')?.dataset.act;
    if (act === 'share') { closeMenu(); openShare(); }
    if (act === 'about') { closeMenu(); openAbout(); }
    if (e.target.closest('a')) closeMenu();
  });
  // swipe left to close
  let sx = null;
  drawer.addEventListener('touchstart', e => { sx = e.touches[0].clientX; }, { passive: true });
  drawer.addEventListener('touchend', e => {
    if (sx != null && sx - e.changedTouches[0].clientX > 50) closeMenu();
    sx = null;
  });
  bar.querySelector('#shareBtn').addEventListener('click', openShare);

  // game subtitle with hidden long-press
  let subtitle = null;
  if (title) {
    subtitle = document.createElement('div');
    subtitle.className = 'subtitle';
    subtitle.innerHTML = `<span class="game">${esc(title.toUpperCase())}</span><span class="mode">${esc(mode)}</span>`;
    if (onTitleLongPress) attachLongPress(subtitle, onTitleLongPress);
  }

  // retry any backup that didn't go out last time
  B.flushOutbox();

  // restore link: #restore=CT1....
  if (location.hash.startsWith('#restore=')) {
    const text = decodeURIComponent(location.hash.slice('#restore='.length));
    history.replaceState(null, '', location.pathname + location.search);
    restoreFromText(text);
  }

  return {
    data: d,
    subtitle,
    setMode(m) { if (subtitle) subtitle.querySelector('.mode').textContent = m; },
    share: openShare,
  };
}

export function attachLongPress(el, fn) {
  let timer = null;
  const start = () => { clearTimeout(timer); timer = setTimeout(fn, 700); };
  const cancel = () => clearTimeout(timer);
  el.addEventListener('pointerdown', start);
  ['pointerup', 'pointerleave', 'pointercancel'].forEach(ev => el.addEventListener(ev, cancel));
  el.addEventListener('contextmenu', e => e.preventDefault());
}

// --- Send Progress ---

export async function openShare() {
  const d = await data();
  const report = await B.buildReport(d, { game: currentGame });
  modal({
    title: 'Send progress to Dad',
    body: `<p>This sends your scores and boxes, plus a backup code so your progress can never get lost.</p>
           <div class="report-preview">${esc(report.text)}</div>
           <div class="note" id="shareNote"></div>`,
    actions: [
      { label: 'Close' },
      {
        label: 'Send', kind: 'primary',
        onClick: (el) => {
          B.share(report.text).then(r => {
            const note = el.querySelector('#shareNote');
            if (!note) return;
            note.textContent = r === 'shared' ? 'Sent. Thanks!'
              : r === 'copied' ? 'Copied. Paste it into a message to Dad.'
              : r === 'cancelled' ? ''
              : 'Select the text above and copy it.';
          });
          return false;
        },
      },
    ],
  });
}

function openAbout() {
  modal({
    title: 'About C Train',
    body: `<p>Games for getting your Chinese back up to speed, a few minutes at a time.</p>
           <p>Your progress is saved on this phone. ${B.autoBackupEnabled()
             ? 'After every run it is also backed up to Dad automatically, so it can\'t get lost if Safari data is cleared.'
             : 'Use Send Progress to Dad now and then. Each message includes a backup code, so your progress can be restored if Safari data is cleared.'}</p>
           <p>No names or personal details are stored.</p>`,
    actions: [{ label: 'OK', kind: 'primary' }],
  });
}

// --- Restore ---

export async function restoreFromText(text, { onDone } = {}) {
  let snap;
  try {
    snap = await B.decode(text);
  } catch (e) {
    modal({ title: 'Restore progress', body: `<p class="error">${esc(e.message)}</p>`, actions: [{ label: 'OK' }] });
    return;
  }
  confirmRestore(snap, { onDone });
}

export function confirmRestore(snap, { onDone } = {}) {
  if (!snap || snap.v !== 1 || typeof snap.words !== 'object') {
    modal({ title: 'Restore progress', body: '<p class="error">That file is not a C Train backup.</p>', actions: [{ label: 'OK' }] });
    return;
  }
  const counts = { 1: 0, 2: 0, 3: 0 };
  for (const arr of Object.values(snap.words)) if (counts[arr[0]] != null) counts[arr[0]]++;
  const nWords = Object.keys(snap.words).length;
  const local = P.snapshot();
  const localWords = Object.keys(local.words).length;
  const when = new Date(snap.t).toLocaleString('en-US', { weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
  modal({
    title: 'Restore progress',
    body: `<p>Backup from <b style="color:var(--text)">${esc(snap.settings?.deviceName || 'an unnamed device')}</b>, ${esc(when)}</p>
           <p>Stage ${snap.settings?.stage ?? 1} · ${nWords} words · ${counts[1]} hard / ${counts[2]} medium / ${counts[3]} easy</p>
           <p>This phone${P.settings().deviceName ? ` (${esc(P.settings().deviceName)})` : ''} has: ${localWords ? `${localWords} words saved. Each word keeps whichever is newer.` : 'nothing saved'}</p>
           ${snap.settings?.deviceName && P.settings().deviceName && snap.settings.deviceName !== P.settings().deviceName
             ? `<p class="error">This backup came from a different device. Only restore it if that's what you meant.</p>` : ''}`,
    actions: [
      { label: 'Cancel' },
      {
        label: 'Restore', kind: 'primary',
        onClick: () => {
          P.restore(snap);
          if (onDone) onDone();
          modal({ title: 'Restored', body: `<p>Progress restored (${nWords} words).</p>`, actions: [{ label: 'OK', kind: 'primary', onClick: () => location.reload() }] });
        },
      },
    ],
  });
}
