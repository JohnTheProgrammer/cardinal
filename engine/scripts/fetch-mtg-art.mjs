// Fetch MTG art crops from Scryfall into src/dsls/mtg/assets/, named by our
// DSL template ids (assets/<id>.jpg). Art-only by design — the client renders
// its own frame around the crop.
//
// Run: npx tsx scripts/fetch-mtg-art.mjs   (tsx so the TS DSL import resolves)
// Preview without fetching: DRY_RUN=1 npx tsx scripts/fetch-mtg-art.mjs
//
// Card discovery enumerates the DSL's card registry DIRECTLY rather than
// regex-scraping cards.ts. A text scrape silently misses every card that isn't
// a literal `id: '…', name: '…'` pair — helper-generated defs
// (shockland/surveilLand/triome/fetchland/talismanDef…), double-quoted
// apostrophe names ("Sheoldred's Edict"), and digit-bearing ids — which left
// 115/589 cards (all non-basic lands, the talismans, etc.) with no art.
//
// Card images © Wizards of the Coast, served by Scryfall — local development
// only; do not redistribute. Scryfall asks for a UA and ~10 req/s max; we do
// ~5/s with a courtesy delay.

import { mkdirSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mtgDsl } from '../src/dsls/mtg/index.js';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(root, '../assets/mtg');
const FULL = join(OUT, 'full');
mkdirSync(FULL, { recursive: true });

const HEADERS = {
  'User-Agent': 'card-game-engine-dev/0.1 (local development)',
  Accept: 'image/jpeg,*/*',
};

// A "real" printed card carries a printed card type; lifted ability/choice
// templates, tokens, and emblems are pseudo-entities with no Scryfall card and
// keep the client's procedural art.
const CARD_TYPES = new Set([
  'land', 'creature', 'artifact', 'enchantment', 'instant', 'sorcery', 'planeswalker', 'battle',
]);
const pairs = Object.entries(mtgDsl.cards ?? {})
  .filter(([id, def]) =>
    def.name
    && !def.isToken
    && !id.endsWith('_emblem')
    && Array.isArray(def.types)
    && def.types.some(t => CARD_TYPES.has(t)))
  .map(([id, def]) => [id, def.name]);

console.log(`enumerated ${pairs.length} real cards from the DSL`);
if (process.env.DRY_RUN) {
  const missing = pairs.filter(([id]) => !existsSync(join(OUT, `${id}.jpg`)));
  console.log(`DRY_RUN: ${missing.length} lack an art crop:`);
  for (const [id, name] of missing.sort()) console.log(`  ${id}  |  ${name}`);
  process.exit(0);
}

// Ambiguous token names get PINNED prints (batch 9 I: bare `named?exact=
// Treasure` handed us the Jurassic World print — a dinosaur guarding the
// hoard — for the game's most common token). Add a pin when a token's art
// comes back themed for a crossover set.
const PINNED_SETS = { Treasure: 'txln' };

// Tokens the client SHOULD art (most tokens keep procedural frames, but the
// ubiquitous ones deserve real crops) — every entry pins a set so Scryfall's
// name resolution can't hand us a crossover print (batch 9 I: bare
// `named?exact=Treasure` returned the Jurassic World dinosaur art).
const TOKEN_ART = [
  ['treasure_token', 'Treasure'],
];

async function grab(dest, name, version, label) {
  if (existsSync(dest)) {
    console.log(`skip   ${label} (exists)`);
    return;
  }
  const pin = PINNED_SETS[name] ? `&set=${PINNED_SETS[name]}` : '';
  const url = `https://api.scryfall.com/cards/named?exact=${encodeURIComponent(name)}${pin}&format=image&version=${version}`;
  let res = await fetch(url, { headers: HEADERS, redirect: 'follow' });
  if (res.status === 429) {
    await new Promise(r => setTimeout(r, 5000));
    res = await fetch(url, { headers: HEADERS, redirect: 'follow' });
  }
  if (!res.ok) {
    console.log(`MISS   ${label} ("${name}", ${res.status})`);
    return;
  }
  writeFileSync(dest, Buffer.from(await res.arrayBuffer()));
  console.log(`saved  ${label} ("${name}")`);
  await new Promise(r => setTimeout(r, 600));
}

// two tiers per card: art CROP (live battlefield permanents) and FULL CARD
// (hand/stack/reveal/inspector render the finished card as-is)
for (const [ourId, name] of pairs) {
  await grab(join(OUT, `${ourId}.jpg`), name, 'art_crop', ourId);
  await grab(join(FULL, `${ourId}.jpg`), name, 'normal', `full/${ourId}`);
}
console.log('done.');

for (const [id, name] of TOKEN_ART) {
  await grab(join(OUT, `${id}.jpg`), name, 'art_crop', id);
  await new Promise(r => setTimeout(r, 120));
}
