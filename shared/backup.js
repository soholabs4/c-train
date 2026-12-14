// Progress reports and backup codes (design §8).
//
// A backup code is the full progress snapshot, compressed:
//   CT1.<base64url(deflate-raw(JSON))>.<crc32 of the data part>
// Any single report is enough to rebuild progress on a fresh phone.

import { BACKUP, CONFIG } from './config.js';
import * as P from './progress.js';
import { ROOT, unlockedIds } from './data.js';
import { displayPinyin } from './decoys.js';

// --- encoding ---

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(str) {
  let c = 0xffffffff;
  for (const b of new TextEncoder().encode(str)) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8);
  return ((c ^ 0xffffffff) >>> 0).toString(16).padStart(8, '0');
}

function toB64url(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromB64url(s) {
  let b = s.replace(/-/g, '+').replace(/_/g, '/');
  while (b.length % 4) b += '=';
  return Uint8Array.from(atob(b), c => c.charCodeAt(0));
}

async function pipe(bytes, stream) {
  const out = new Blob([bytes]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(out).arrayBuffer());
}

export async function encode(snap) {
  const bytes = new TextEncoder().encode(JSON.stringify(snap));
  const data = toB64url(await pipe(bytes, new CompressionStream('deflate-raw')));
  return `CT1.${data}.${crc32(data)}`;
}

// Finds a code anywhere in pasted text. Tolerates line wraps, spaces and
// "> " quote markers that email clients add.
export function extractCode(text) {
  const s = String(text || '');
  const start = s.indexOf('CT1.');
  if (start < 0) return null;
  const tail = s.slice(start + 4);
  const m = /^([A-Za-z0-9_\-\s>]+?)\.[\s>]*([0-9a-f]{8})(?![0-9a-f])/.exec(tail);
  if (!m) return null;
  return { data: m[1].replace(/[\s>]/g, ''), crc: m[2] };
}

export async function decode(text) {
  const code = extractCode(text);
  if (!code) throw new Error('No backup code found. Paste the whole message, including the line starting with CT1.');
  if (crc32(code.data) !== code.crc) throw new Error('This backup code is incomplete or was changed. Try copying it again.');
  let snap;
  try {
    const bytes = await pipe(fromB64url(code.data), new DecompressionStream('deflate-raw'));
    snap = JSON.parse(new TextDecoder().decode(bytes));
  } catch {
    throw new Error('This backup code could not be read.');
  }
  if (snap.v !== 1) throw new Error('This backup is from a newer version of C Train.');
  return snap;
}

// --- reports ---

export function rankFor(score) {
  if (score >= 90) return 'S';
  if (score >= 80) return 'A';
  if (score >= 70) return 'B';
  if (score >= 60) return 'C';
  if (score >= 50) return 'D';
  return 'F';
}

function fmtTime(t) {
  const d = new Date(t);
  const date = d.toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
  const time = d.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' }).toLowerCase();
  return `${date}, ${time}`;
}

function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }

export function restoreLink(code) {
  return `${ROOT.href}#restore=${code}`;
}

// Builds the readable report + backup code. `data` comes from loadData().
export async function buildReport(data, { game = 'triage' } = {}) {
  const scope = game === 'scope';
  const lineup = game === 'lineup';
  const s = P.settings();
  const m = P.meta();
  const snap = P.snapshot();
  const code = await encode(snap);
  const ids = unlockedIds(data, s.stage);
  const counts = P.boxCounts(ids);
  const seen = ids.length - counts[0];
  const hard = ids.filter(id => P.state(id).box === 1).map(id => data.words[id].hanzi);
  const today = P.dayNumber();
  const weekRuns = m.runs.filter(r => today - r[0] < 7);
  const weekMin = Math.round(weekRuns.reduce((a, r) => a + (r[7] || 0), 0) / 60);
  const bestKeys = scope ? [] : ['placement', 'practice'];
  const best = Math.max(...bestKeys.map(k => m.bests[k] ?? -1), -1);
  const run = scope ? null : m.lastRun;
  const sr = scope ? m.lastScope : null;
  const lr = lineup ? m.lineup?.last || null : null;
  const stageCount = data.stages.length;
  const stageTitle = data.stages.find(x => x.stage === s.stage)?.title || '';
  const h = id => data.words[id]?.hanzi || id;

  const lines = [`C Train · ${scope ? 'Scope & Strike' : lineup ? 'Mandarin Lineup' : 'Hanzi Triage'} · ${s.deviceName || 'unnamed device'} · ${fmtTime(Date.now())}`];
  if (run) {
    const when = P.dayNumber(run.t) === today ? '' : ` (${new Date(run.t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })})`;
    lines.push(`Last run${when}: ${cap(run.mode)} · ${run.score} ${rankFor(run.score)}  (Sight ${run.sight} · Sound ${run.sound} · Speed ${run.speed} · Rematch ${run.rematch})`);
  }
  if (lr) {
    const when = P.dayNumber(lr.t) === today ? '' : ` (${new Date(lr.t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })})`;
    lines.push(`Last season${when}: ${lr.levelName || cap(lr.level)} · ${lr.record} ${lr.rank}  (Order ${lr.order} · Words ${lr.words} · Clean ${lr.clean} · Pace ${lr.pace})`);
    const fouls = [...(lr.fouls || []).map(f => `${f.label} ×${f.n}`), ...(lr.wrong || []).map(w => `wrong player ${w.got} (wanted ${w.wanted})`)];
    if (fouls.length) lines.push(`Fouls: ${fouls.slice(0, 8).join(' · ')}`);
    const boxName = ['new', 'Hard', 'Medium', 'Easy'];
    const pats = Object.entries(m.lineup?.patterns || {}).map(([id, st]) => `${(lr.patternNames || {})[id] || id} ${boxName[st.box || 0]}`);
    if (pats.length) lines.push(`Patterns: ${pats.join(' · ')}`);
    const flags = (m.lineup?.flags || []).slice(-5);
    if (flags.length) lines.push(`Flagged sentences: ${flags.map(f => `${f.hanzi} "${f.english}"`).join(' · ')}`);
  }
  if (sr) {
    const when = P.dayNumber(sr.t) === today ? '' : ` (${new Date(sr.t).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })})`;
    const head = sr.mode === 'blitz' ? `${sr.found} words found · ${sr.score} pts ${sr.rank}` : `${sr.score} ${sr.rank}`;
    lines.push(`Last run${when}: ${cap(sr.mode)} · ${head}  (Accuracy ${sr.accuracy} · Speed ${sr.speed} · Streak ${sr.streak} · Focus ${sr.focus})`);
    if (sr.misses && sr.misses.length) lines.push(`Missed: ${sr.misses.map(x => `${h(x.w)} (shot ${x.shot})`).join(' · ')}`);
    const sb = ['mission', 'blitz'].filter(k => m.bests[`scope-${k}`] != null).map(k => `${k} ${m.bests[`scope-${k}`]}`);
    if (m.bests['scope-streak'] != null) sb.push(`streak ${m.bests['scope-streak']}`);
    if (sb.length) lines.push(`Scope bests: ${sb.join(' · ')}`);
  }
  lines.push(`Stage ${s.stage} of ${stageCount}: ${stageTitle} (auto-unlock ${s.autoUnlock ? 'on' : 'off'}) · ${seen} / ${ids.length} words seen`);
  lines.push(`Boxes: ${counts[1]} hard · ${counts[2]} medium · ${counts[3]} easy`);
  if (run && run.moved) {
    const parts = [];
    if (run.moved.up.length) parts.push(`↑ ${run.moved.up.length} up (${run.moved.up.map(h).join(' ')})`);
    if (run.moved.down.length) parts.push(`↓ ${run.moved.down.length} to Hard (${run.moved.down.map(h).join(' ')})`);
    if (run.moved.placed.length) parts.push(`+${run.moved.placed.length} placed`);
    if (parts.length) lines.push(`Moved: ${parts.join(' · ')}`);
  }
  if (hard.length) lines.push(`Still hard: ${hard.slice(0, 30).join(' ')}${hard.length > 30 ? ' …' : ''}`);
  if (run && run.slips && run.slips.length) {
    lines.push(`Tone slips: ${run.slips.map(x => `${h(x.w)} ${displayPinyin(data.words[x.w]?.pinyin || '')}→${x.picked}`).join(' · ')}`);
  }
  const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
  lines.push(`This week: ${plural(weekRuns.length, 'run')} · ${weekMin} min · streak ${plural(P.streakDays(), 'day')}${best >= 0 ? ` · best ${best} ${rankFor(best)}` : ''}`);
  const summary = lines.join('\n');
  if (code.length <= CONFIG.RESTORE_LINK_MAX) {
    lines.push('', `Restore link: ${restoreLink(code)}`);
  }
  lines.push('', "— backup code (don't edit) —", code);

  const fields = {
    token: BACKUP.TOKEN,
    sent_at: new Date().toISOString(),
    device: P.deviceLabel(s), // Sheet column: "Leo's iPhone (k3x9qa)"
    game,
    mode: lr ? lr.level : (sr || run)?.mode || '',
    score: (lr || sr || run)?.score ?? '',
    rank: lr ? lr.rank : sr ? sr.rank : run ? rankFor(run.score) : '',
    sight: run?.sight ?? '',
    sound: run?.sound ?? '',
    speed: lr ? lr.pace : (sr || run)?.speed ?? '',
    rematch: run?.rematch ?? '',
    stage: s.stage,
    hard: counts[1],
    medium: counts[2],
    easy: counts[3],
    unseen: counts[0],
    hard_list: hard.join(' '),
    tone_slips: (run?.slips || []).map(x => `${h(x.w)}→${x.picked}`).join(' '),
    streak: P.streakDays(),
    report: summary,
    backup_code: code,
  };
  return { text: lines.join('\n'), code, fields };
}

// --- channel A: share sheet / clipboard ---

export async function share(text) {
  if (navigator.share) {
    try {
      await navigator.share({ text });
      return 'shared';
    } catch (e) {
      if (e && e.name === 'AbortError') return 'cancelled';
    }
  }
  try {
    await navigator.clipboard.writeText(text);
    return 'copied';
  } catch {
    return 'manual';
  }
}

// --- channel B: auto-backup to Google Sheet via Apps Script ---

export function autoBackupEnabled() { return !!BACKUP.URL; }

function logBackup(entry) {
  const log = P.read(P.KEYS.backupLog, []);
  log.unshift(entry);
  P.write(P.KEYS.backupLog, log.slice(0, 5));
}

export function backupStatus() {
  const log = P.read(P.KEYS.backupLog, []);
  const lastOk = log.find(e => e.ok);
  return {
    enabled: autoBackupEnabled(),
    pending: !!P.read(P.KEYS.outbox, null),
    lastOkAt: lastOk ? lastOk.t : null,
    log,
  };
}

export async function autoSend(fields) {
  if (!autoBackupEnabled()) return 'off';
  P.write(P.KEYS.outbox, fields); // only the newest matters: each report is complete
  return flushOutbox();
}

export async function flushOutbox() {
  const fields = P.read(P.KEYS.outbox, null);
  if (!fields || !autoBackupEnabled()) return 'empty';
  try {
    // text/plain + no-cors avoids the CORS preflight Apps Script can't answer.
    // The response is opaque, so "sent" means the request left the phone.
    await fetch(BACKUP.URL, {
      method: 'POST',
      mode: 'no-cors',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(fields),
    });
    P.remove(P.KEYS.outbox);
    logBackup({ t: Date.now(), ok: true });
    return 'sent';
  } catch (e) {
    logBackup({ t: Date.now(), ok: false, error: String(e && e.message || e) });
    return 'failed';
  }
}

// Builds a fresh report from current progress and sends it.
export async function backupNow(data, opts) {
  const report = await buildReport(data, opts);
  return autoSend(report.fields);
}
