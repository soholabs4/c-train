/**
 * C Train auto-backup receiver.
 *
 * Paste this into Extensions → Apps Script on your Google Sheet, set TOKEN
 * to the same value as BACKUP.TOKEN in shared/config.js, then
 * Deploy → New deployment → Web app (Execute as: Me, Who has access: Anyone).
 * Put the web app URL in BACKUP.URL in shared/config.js.
 *
 * Every finished run adds one row to the "Runs" tab. The newest row's
 * backup_code cell is all you need to restore his progress.
 */

const TOKEN = 'change-me-to-match-config-js';
const SHEET_NAME = 'Runs';
const COLUMNS = [
  'sent_at', 'device', 'game', 'mode', 'score', 'rank', 'sight', 'sound', 'speed', 'rematch',
  'stage', 'hard', 'medium', 'easy', 'unseen', 'streak', 'hard_list', 'tone_slips', 'report', 'backup_code',
];

function doPost(e) {
  let body;
  try {
    body = JSON.parse(e.postData.contents);
  } catch (err) {
    return ContentService.createTextOutput('bad json');
  }
  if (body.token !== TOKEN) return ContentService.createTextOutput('bad token');

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const sheet = ss.getSheetByName(SHEET_NAME) || ss.insertSheet(SHEET_NAME);
    if (sheet.getLastRow() === 0) {
      sheet.appendRow(COLUMNS);
      sheet.setFrozenRows(1);
    }
    sheet.appendRow(COLUMNS.map(c => (body[c] === undefined ? '' : body[c])));
  } finally {
    lock.releaseLock();
  }
  return ContentService.createTextOutput('ok');
}

/**
 * Optional: a daily email digest. In Apps Script, open Triggers → Add trigger →
 * dailyDigest, time-driven, day timer. Sends nothing on days with no runs.
 */
function dailyDigest() {
  const sheet = SpreadsheetApp.getActiveSpreadsheet().getSheetByName(SHEET_NAME);
  if (!sheet || sheet.getLastRow() < 2) return;
  const rows = sheet.getDataRange().getValues();
  const head = rows.shift();
  const col = name => head.indexOf(name);
  const since = Date.now() - 24 * 60 * 60 * 1000;
  const today = rows.filter(r => new Date(r[col('sent_at')]).getTime() >= since && r[col('score')] !== '');
  if (!today.length) return;
  const last = today[today.length - 1];
  const lines = today.map(r => `${r[col('mode')]} run: ${r[col('score')]} ${r[col('rank')]} (sight ${r[col('sight')]}, sound ${r[col('sound')]})`);
  const body = [
    `${today.length} run(s) in the last 24 hours:`,
    ...lines,
    '',
    last[col('report')],
    '',
    "— backup code (don't edit) —",
    last[col('backup_code')],
  ].join('\n');
  MailApp.sendEmail(Session.getEffectiveUser().getEmail(), 'C Train daily progress', body);
}
