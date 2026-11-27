// Decoy generation: tone variants for pinyin, look-alike / same-length
// words for meanings and characters.
//
// Pinyin in the data uses '|' to join syllables inside a word and a space
// between words, e.g. "Zhōng|guó", "bú kè|qi". displayPinyin() removes '|'.

const TONES = { a: 'āáǎà', e: 'ēéěè', i: 'īíǐì', o: 'ōóǒò', u: 'ūúǔù', ü: 'ǖǘǚǜ' };
const MARKED = {};
for (const [base, marks] of Object.entries(TONES)) {
  [...marks].forEach((c, i) => { MARKED[c] = [base, i + 1]; });
}
const VOWELS = 'aeiouü';

export function displayPinyin(p) {
  return p.replace(/\|/g, '');
}

function splitParts(p) {
  // Even indices are syllables, odd indices are separators ('|' or ' ').
  return p.split(/([| ])/);
}

export function syllableTone(s) {
  for (const ch of s) {
    const m = MARKED[ch.toLowerCase()];
    if (m) return m[1];
  }
  return 0;
}

function stripTone(s) {
  return [...s].map(ch => {
    const m = MARKED[ch.toLowerCase()];
    if (!m) return ch;
    return ch === ch.toLowerCase() ? m[0] : m[0].toUpperCase();
  }).join('');
}

// Standard placement: a or e takes the mark; in "ou" the o; otherwise the last vowel.
export function setTone(s, tone) {
  const plain = stripTone(s);
  if (!tone) return plain;
  const lower = plain.toLowerCase();
  let idx = lower.indexOf('a');
  if (idx < 0) idx = lower.indexOf('e');
  if (idx < 0 && lower.includes('ou')) idx = lower.indexOf('o');
  if (idx < 0) {
    for (let i = lower.length - 1; i >= 0; i--) {
      if (VOWELS.includes(lower[i])) { idx = i; break; }
    }
  }
  if (idx < 0) return plain;
  const chars = [...plain];
  const base = chars[idx].toLowerCase();
  const marked = TONES[base][tone - 1];
  chars[idx] = chars[idx] === base ? marked : marked.toUpperCase();
  return chars.join('');
}

export function shuffle(arr, rng = Math.random) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

// Up to n wrong-tone versions of a pinyin string, as display strings.
// Changes one syllable at a time, spreading changes across syllables.
export function toneVariants(pinyin, n = 3, rng = Math.random) {
  const parts = splitParts(pinyin);
  const original = displayPinyin(pinyin);
  const bySyllable = [];
  for (let i = 0; i < parts.length; i += 2) {
    const t = syllableTone(parts[i]);
    const opts = [];
    for (const nt of [1, 2, 3, 4]) {
      if (nt === t) continue;
      const copy = parts.slice();
      copy[i] = setTone(parts[i], nt);
      opts.push(displayPinyin(copy.join('')));
    }
    // Toned syllables are better decoy targets than neutral ones.
    bySyllable.push({ toned: t !== 0, opts: shuffle(opts, rng) });
  }
  bySyllable.sort((a, b) => Number(b.toned) - Number(a.toned));
  const out = [];
  let round = 0;
  while (out.length < n && bySyllable.some(s => s.opts.length)) {
    const s = bySyllable[round % bySyllable.length];
    const next = s.opts.shift();
    if (next && next !== original && !out.includes(next)) out.push(next);
    round++;
  }
  return out;
}

// --- English meaning decoys ---

function glosses(english) {
  return english
    .toLowerCase()
    .replace(/\([^)]*\)/g, '')
    .split(/[\/,;]/)
    .map(s => s.replace(/[….!?]/g, '').trim())
    .filter(Boolean);
}

export function meaningsClash(a, b) {
  const ga = glosses(a), gb = glosses(b);
  if (!ga.length || !gb.length) return a.toLowerCase() === b.toLowerCase();
  return ga.some(x => gb.includes(x));
}

function len(h) { return [...h].length; }

function isLookalike(word, other) {
  return (word.lookalikes || []).includes(other.hanzi) || (other.lookalikes || []).includes(word.hanzi);
}

// Pick n other words to use as meaning decoys.
export function meaningDecoys(word, pool, n = 3, rng = Math.random) {
  const ok = pool.filter(w => w.id !== word.id && w.hanzi !== word.hanzi && !meaningsClash(w.english, word.english));
  const tiers = [
    ok.filter(w => isLookalike(word, w)),
    ok.filter(w => len(w.hanzi) === len(word.hanzi) && w.stage === word.stage),
    ok.filter(w => len(w.hanzi) === len(word.hanzi)),
    ok,
  ];
  const picked = [];
  const seenEnglish = new Set([word.english.toLowerCase()]);
  for (const tier of tiers) {
    for (const w of shuffle(tier, rng)) {
      if (picked.length >= n) break;
      if (picked.includes(w) || seenEnglish.has(w.english.toLowerCase())) continue;
      if (picked.some(p => meaningsClash(p.english, w.english))) continue;
      picked.push(w);
      seenEnglish.add(w.english.toLowerCase());
    }
  }
  return picked.slice(0, n);
}

// --- Character decoys for pinyin → 字 ---

function samePinyin(a, b) {
  return displayPinyin(a).toLowerCase().replace(/[\s']/g, '') === displayPinyin(b).toLowerCase().replace(/[\s']/g, '');
}

function toneless(p) {
  return stripTone(displayPinyin(p)).toLowerCase();
}

function sharesSound(a, b) {
  const sa = splitParts(a).filter((_, i) => i % 2 === 0).map(s => stripTone(s).toLowerCase().replace(/'/g, ''));
  const sb = splitParts(b).filter((_, i) => i % 2 === 0).map(s => stripTone(s).toLowerCase().replace(/'/g, ''));
  return sa.some(x => sb.includes(x));
}

// Returns n hanzi strings that are wrong answers for this word's pinyin.
export function hanziDecoys(word, pool, n = 3, rng = Math.random) {
  const byHanzi = new Map(pool.map(w => [w.hanzi, w]));
  const out = [];
  const add = h => {
    if (out.length >= n || h === word.hanzi || out.includes(h)) return;
    const known = byHanzi.get(h);
    if (known && samePinyin(known.pinyin, word.pinyin)) return; // 他/她/它 are all tā
    out.push(h);
  };
  for (const h of shuffle(word.lookalikes || [], rng)) add(h);
  const sameLen = pool.filter(w => w.id !== word.id && len(w.hanzi) === len(word.hanzi));
  for (const w of shuffle(sameLen.filter(w => sharesSound(w.pinyin, word.pinyin) || toneless(w.pinyin) === toneless(word.pinyin)), rng)) add(w.hanzi);
  for (const w of shuffle(sameLen, rng)) add(w.hanzi);
  for (const w of shuffle(pool, rng)) add(w.hanzi);
  return out;
}
