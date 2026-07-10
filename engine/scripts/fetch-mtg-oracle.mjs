// Fetch verified oracle data for every card in docs/mtg-cards-list.txt from
// Scryfall, producing docs/mtg-oracle.json — the trimmed machine cache. The
// per-card source of truth (`src/dsls/mtg/cards/<id>/oracle.json`) is written
// from that cache by `scripts/generate-card-oracle.mjs`.
// Run: node scripts/fetch-mtg-oracle.mjs
// Resumable: already-fetched cards in docs/mtg-oracle.json are skipped, so a
// 429 storm or crash just means rerunning. Scryfall asks for a UA and
// ~10 req/s max; we do ~7/s with a courtesy delay.
//
// Oracle text © Wizards of the Coast, served by Scryfall — local development
// reference only.

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const LIST = join(root, 'docs/mtg-cards-list.txt');
const JSON_OUT = join(root, 'docs/mtg-oracle.json');

const HEADERS = {
  'User-Agent': 'card-game-engine-dev/0.1 (local development)',
  Accept: 'application/json',
};

// The list file is UTF-8 that was mojibake'd through Latin-1 at some point
// ("LÃ³rien" for "Lórien"). Round-trip any name showing the signature back
// to real UTF-8 before querying.
const demojibake = (s) => (s.includes('Ã') ? Buffer.from(s, 'latin1').toString('utf8') : s);

const rows = readFileSync(LIST, 'utf8')
  .split('\n')
  .map((l) => l.trim())
  .filter(Boolean)
  .map((l) => l.split('\t'))
  .filter((p) => p.length >= 2)
  .map(([section, name]) => ({ section, name: demojibake(name.trim()) }));

console.log(`list: ${rows.length} cards`);

// Trim a Scryfall card (or face) to the fields implementation needs.
const trimFace = (f) => ({
  name: f.name,
  mana_cost: f.mana_cost ?? '',
  type_line: f.type_line ?? '',
  oracle_text: f.oracle_text ?? '',
  ...(f.power !== undefined ? { power: f.power } : {}),
  ...(f.toughness !== undefined ? { toughness: f.toughness } : {}),
  ...(f.loyalty !== undefined ? { loyalty: f.loyalty } : {}),
  ...(f.defense !== undefined ? { defense: f.defense } : {}),
});

const trim = (c) => ({
  ...trimFace(c),
  cmc: c.cmc,
  colors: c.colors ?? c.card_faces?.[0]?.colors ?? [],
  color_identity: c.color_identity ?? [],
  layout: c.layout,
  keywords: c.keywords ?? [],
  ...(c.produced_mana ? { produced_mana: c.produced_mana } : {}),
  ...(c.card_faces ? { card_faces: c.card_faces.map(trimFace) } : {}),
});

const cache = existsSync(JSON_OUT) ? JSON.parse(readFileSync(JSON_OUT, 'utf8')) : {};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// GET with escalating backoff on 429/5xx — a 429 is never a miss, only a wait.
async function get(url) {
  for (const wait of [0, 5000, 15000, 30000, 60000]) {
    if (wait) {
      console.log(`  backoff ${wait / 1000}s`);
      await sleep(wait);
    }
    const res = await fetch(url, { headers: HEADERS });
    if (res.status === 429 || res.status >= 500) continue;
    return res;
  }
  throw new Error(`rate-limited beyond patience: ${url}`);
}

async function fetchCard(name) {
  for (const param of ['exact', 'fuzzy']) {
    const res = await get(`https://api.scryfall.com/cards/named?${param}=${encodeURIComponent(name)}`);
    if (res.ok) return trim(await res.json());
    await sleep(300);
  }
  return null;
}

const misses = [];
let fetched = 0;
for (const { name } of rows) {
  if (cache[name]) continue;
  const card = await fetchCard(name);
  if (!card) {
    misses.push(name);
    console.log(`MISS   ${name}`);
    continue;
  }
  cache[name] = card;
  fetched++;
  if (fetched % 25 === 0) {
    writeFileSync(JSON_OUT, JSON.stringify(cache, null, 1));
    console.log(`… ${fetched} fetched (checkpoint)`);
  }
  await sleep(300);
}
writeFileSync(JSON_OUT, JSON.stringify(cache, null, 1));
console.log(`fetched ${fetched} new, ${Object.keys(cache).length} total, ${misses.length} misses`);
// The per-card source of truth (`src/dsls/mtg/cards/<id>/oracle.json`) is
// written from this cache by `scripts/generate-card-oracle.mjs`; run that next.
