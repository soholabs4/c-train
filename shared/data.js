// Loads the stage list, game list and word data. Paths are relative to the
// site root so it works on GitHub Pages project sites (/repo-name/...).

export const ROOT = new URL('../', import.meta.url);

let cache = null;

async function json(path) {
  // 'no-cache' = always ask GitHub whether the file changed (cheap when it
  // hasn't), so new stages appear right away even in a Home Screen app.
  const res = await fetch(new URL(path, ROOT), { cache: 'no-cache' });
  if (!res.ok) throw new Error(`Could not load ${path} (${res.status})`);
  return res.json();
}

export function loadData() {
  if (!cache) cache = load();
  return cache;
}

async function load() {
  const [stageList, gameList] = await Promise.all([json('data/stages.json'), json('data/games.json')]);
  const stages = stageList.stages;
  const decks = await Promise.all(stages.filter(s => s.file).map(s => json(`data/${s.file}`)));
  const words = {};
  const byStage = {};
  for (const deck of decks) {
    byStage[deck.stage] = [];
    for (const w of deck.words) {
      words[w.id] = { ...w, stage: deck.stage };
      byStage[deck.stage].push(w.id);
    }
  }
  return { stages, games: gameList.games, words, byStage };
}

export function stageHasWords(data, n) {
  return !!(data.byStage[n] && data.byStage[n].length);
}

export function unlockedIds(data, stage) {
  const ids = [];
  for (let n = 1; n <= stage; n++) ids.push(...(data.byStage[n] || []));
  return ids;
}

export function lastPlayableStage(data) {
  return Math.max(1, ...Object.keys(data.byStage).map(Number));
}
