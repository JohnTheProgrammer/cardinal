// Fetch Hearthstone card art crops from HearthstoneJSON into
// src/dsls/hearthstone/assets/, named by our DSL template ids
// (assets/<id>.jpg — the convention clients resolve by default).
//
// Art-only by design: the client renders its own frame/stats/text around the
// crop, so buffs, damage and oracle text stay live. Run: node scripts/fetch-hearthstone-art.mjs
//
// Art © Blizzard Entertainment, served by hearthstonejson.com — for local
// development only; do not redistribute.

import { mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(root, '../assets/hearthstone');
const FULL = join(OUT, 'full');
mkdirSync(FULL, { recursive: true });

const UA = { 'User-Agent': 'card-game-engine-dev/0.1 (local development)' };

// our id → official name where they differ from the def's display name
const NAME_ALIASES = {
  arcane_missile: 'Arcane Missiles',
};

// extras that are not cards in our DSL map: hero powers and hero portraits,
// fetched by their official ids (used for the power button / hero portrait)
const EXTRAS = {
  power_fireblast: 'CS2_034',
  power_reinforce: 'CS2_101',
  hero_fireblast: 'HERO_08', // Jaina Proudmoore
  hero_reinforce: 'HERO_01', // Garrosh? no — see resolution below
};

// Parse (id, name) pairs straight from the DSL source — single source of truth.
const cardsTs = readFileSync(join(root, 'src/dsls/hearthstone/cards.ts'), 'utf8');
const pairs = [...cardsTs.matchAll(/id: "([a-z_]+)",\s*name: "([^"]+)"/g)]
  .map(m => [m[1], m[2]])
  .filter(([id]) => id !== 'mulligan');

console.log(`found ${pairs.length} cards in the DSL`);

const db = await (await fetch('https://api.hearthstonejson.com/v1/latest/enUS/cards.json', { headers: UA })).json();
const byName = new Map();
for (const c of db) {
  if (!c.name || !c.id) continue;
  const list = byName.get(c.name) ?? [];
  list.push(c);
  byName.set(c.name, list);
}

// Prefer the classic printings (canonical art): CS1/CS2/EX1/NEW1/GAME/HERO ids,
// then collectible, then shortest id.
function pick(cands) {
  const rank = c =>
    (/^(CS1|CS2|EX1|NEW1|GAME|HERO)_/.test(c.id) ? 0 : 1) * 10 + (c.collectible ? 0 : 1);
  return [...cands].sort((a, b) => rank(a) - rank(b) || a.id.length - b.id.length || a.id.localeCompare(b.id))[0];
}

// resolve hero portraits by name instead of guessing ids
const heroOf = name => pick(byName.get(name) ?? []);
EXTRAS.hero_fireblast = heroOf('Jaina Proudmoore')?.id ?? EXTRAS.hero_fireblast;
EXTRAS.hero_reinforce = heroOf('Uther Lightbringer')?.id ?? EXTRAS.hero_reinforce;

async function grabOne(dest, url, label) {
  if (existsSync(dest)) {
    console.log(`skip   ${label} (exists)`);
    return;
  }
  const res = await fetch(url, { headers: UA });
  if (!res.ok) {
    console.log(`MISS   ${label} (${res.status})`);
    return;
  }
  writeFileSync(dest, Buffer.from(await res.arrayBuffer()));
  console.log(`saved  ${label}`);
}

// two tiers per card: the art CROP (live board entities re-render stats around
// it) and the FULL RENDER (hand/reveal/inspector show the finished card as-is)
async function grab(ourId, officialId) {
  await grabOne(join(OUT, `${ourId}.jpg`), `https://art.hearthstonejson.com/v1/256x/${officialId}.jpg`, `${ourId} ← ${officialId}`);
  await grabOne(join(FULL, `${ourId}.png`), `https://art.hearthstonejson.com/v1/render/latest/enUS/512x/${officialId}.png`, `full/${ourId} ← ${officialId}`);
}

for (const [ourId, defName] of pairs) {
  const name = NAME_ALIASES[ourId] ?? defName;
  const cands = byName.get(name);
  if (!cands?.length) {
    console.log(`NONAME ${ourId} ("${name}")`);
    continue;
  }
  await grab(ourId, pick(cands).id);
  await new Promise(r => setTimeout(r, 120));
}
for (const [ourId, officialId] of Object.entries(EXTRAS)) {
  await grab(ourId, officialId);
  await new Promise(r => setTimeout(r, 120));
}
console.log('done.');
