# C Train

Phone-first Chinese practice games. Static site: plain HTML/CSS/JS modules,
no build step, hosted on GitHub Pages. Design notes live in
`../scratchpad/design-hanzi-triage.md`.

## Games

| Game | Path | Status |
|---|---|---|
| Hanzi Triage | `triage/` | live |
| Scope & Strike | `scope/` | live |
| Hanzi Perceptle, Mandarin Lineup, Lane Runner | | soon |

**Scope & Strike** (pinyin → characters shooting game) uses every word in the
unlocked stages, placed or not, so it's playable from day one. Mission misses
(first shot only) send a word to Hard; Blitz misses are listed but don't move
boxes. Options on its home screen: sniper or quick-tap controls, sound, and
which stages' words to use. Open `scope/?debug` to get a `window.__scope` hook
for testing from the browser console.

The ☰ menu reads `data/games.json`. To add a game, build its page (include
`shared/theme.css` and call `initShell()` from `shared/shell.js`), then set its
entry to `"status": "live"`.

## Run locally

```bash
python3 -m http.server 8642
```

Open http://localhost:8642. To try it on a phone on the same Wi-Fi, use your
computer's local IP instead of `localhost`.

## Tests

```bash
node --test tests/*.test.js
```

Covers box rules, tone-variant decoys, card picking, scoring, and the backup
code round trip.

## Deploy to GitHub Pages

1. Create a GitHub repo (it can be private only on paid plans; on free plans
   the Pages site is public, so keep names and school details out of it).
2. Push the contents of this `source/` folder to the repo root.
3. Repo → Settings → Pages → "Deploy from a branch" → `main` / root.
4. The site appears at `https://<user>.github.io/<repo>/`.

On his phone, open the site in Safari → Share → **Add to Home Screen** so it
launches full-screen like an app.

## Adding words / stages

Each stage is one file in `data/` (`stage-01.json` …). To add stage 3:

1. Create `data/stage-03.json` following the same format.
2. Set `"file": "stage-03.json"` for stage 3 in `data/stages.json`.
3. Push. Auto-unlock will open it once 70% of stage 2 is Medium/Easy.

Word format:

```json
{ "id": "s03_jintian", "hanzi": "今天", "pinyin": "jīn|tiān", "english": "today",
  "phrase": "今天星期几？", "phrase_english": "What day is it today?",
  "slots": ["time"], "lookalikes": ["明天", "昨天"] }
```

- `pinyin`: `|` joins syllables inside a word, a space separates words
  (`"bú kè|qi"` shows as "bú kèqi"). The game uses the syllables to make
  wrong-tone decoys.
- `id` must **never change** once shipped; saved progress refers to it.
- `slots`: which sentence positions the word can fill, for Mandarin Lineup.
  One or more of: subject, object, verb, modal, time, place, preposition,
  adverb, adjective, number, measure, determiner, question, particle,
  connector, phrase.
- `lookalikes` (optional): characters/words that are easy to confuse with this
  one. Used for decoys.
- `decoys_pinyin` (optional): hand-picked wrong pinyin, if the automatic
  tone variants aren't good.

**Please have someone fluent check stages 1–4.** In particular: tone-sandhi
display choices (不客气 as "bú kèqi", 一些 as "yìxiē"), the starter phrases, and
whether English glosses match how his class phrases them. A few phrases use
common characters from later stages (有, 的, 很).

## Progress, reports and backup

- Progress is saved on the phone (`localStorage`) as a baseline snapshot plus
  every answer since.
- **⤴ / Send Progress to Dad** opens the share sheet with a readable report and
  a `CT1.…` backup code. Any one report can rebuild all progress.
- **Restore:** long-press the HANZI TRIAGE title → parent code → *Restore from
  a report* → paste the whole message. Early on, reports also include a
  tap-to-restore link.

### Auto-backup setup (optional, ~15 min, recommended)

Sends a report to a Google Sheet you own after every run, with nothing for
him to do.

1. Create a new Google Sheet (e.g. "C Train progress").
2. Extensions → Apps Script. Replace the editor contents with
   `tools/apps-script.gs`.
3. Change `TOKEN` at the top to a random string (e.g. 20 letters/numbers).
4. Deploy → New deployment → type **Web app** → Execute as **Me**, Who has
   access **Anyone** → Deploy → authorize → copy the web app URL.
5. In `shared/config.js` set `BACKUP.URL` to that URL and `BACKUP.TOKEN` to the
   same token. Push.
6. Optional daily email: in Apps Script → Triggers → Add trigger →
   `dailyDigest`, time-driven, day timer.

Notes:
- The page can't read Apps Script's response (browser security), so "sent"
  in the app means the request left the phone. If rows don't appear, check the
  token and that the deployment access is "Anyone".
- If you edit the script later, use Deploy → Manage deployments → edit →
  **New version**, so the URL stays the same.
- The URL and token are visible in the public page source. The data has no
  name or school, and the token only filters out random junk.

## Parent panel

Long-press the **HANZI TRIAGE** title. The first time, it asks you to set a
4-digit code. From there: name the device, change stage, toggle auto-unlock,
back up now, restore, export/import a backup file, reset a stage.

**Name each device** (e.g. "Leo's iPhone", "Dad test"). The name appears in
reports and in the Sheet's `device` column as `Leo's iPhone (k3x9qa)`, so test
rows are easy to tell apart. When restoring, use a code from his device's rows;
the restore screen warns if a backup came from a different named device.
