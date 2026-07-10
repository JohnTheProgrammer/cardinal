// Fetch OFFICIAL Scryfall oracle text for every card whose oracle.json is still
// source:"def" (i.e. was synthesized from the def) and is a real card — never
// synthesize oracle text for a real card. Tokens (isToken), emblems, and engine
// pseudo-entities are skipped (no Scryfall card exists); genuine 404s are
// reported. Results are merged into docs/mtg-oracle.json (keyed by the def's
// name — front OR back face), so `generate-card-oracle.mjs` then emits
// source:"scryfall" for them. Run: ../node_modules/.bin/tsx scripts/fetch-missing-oracle.mjs
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mtgCards } from '../src/dsls/mtg/cards/index.ts';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const CACHE = join(root, 'docs/mtg-oracle.json');
const cardsDir = join(root, 'src/dsls/mtg/cards');
const cache = JSON.parse(readFileSync(CACHE, 'utf8'));
const HEADERS = { 'User-Agent': 'card-game-engine-dev/0.1 (local development)', Accept: 'application/json' };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function get(url) {
    for (const wait of [0, 3000, 8000, 20000, 45000]) {
        if (wait) await sleep(wait);
        try {
            const res = await fetch(url, { headers: HEADERS });
            if (res.status === 429 || res.status >= 500) continue;
            return res;
        } catch { /* transient network — retry after backoff */ }
    }
    return null; // exhausted patience — caller treats as a soft miss (resumable)
}

const trimFace = (f) => ({
    name: f.name, mana_cost: f.mana_cost ?? '', type_line: f.type_line ?? '', oracle_text: f.oracle_text ?? '',
    ...(f.power !== undefined ? { power: f.power } : {}), ...(f.toughness !== undefined ? { toughness: f.toughness } : {}),
    ...(f.loyalty !== undefined ? { loyalty: f.loyalty } : {}),
});

// which cards still need real oracle text
const targets = [];
for (const [id, def] of Object.entries(mtgCards)) {
    const o = JSON.parse(readFileSync(join(cardsDir, id, 'oracle.json'), 'utf8'));
    if (o.source !== 'def') continue;
    if (def.isToken) continue;
    if (/_emblem$/.test(id) || /^Emblem/.test(def.name)) continue;
    targets.push({ id, name: def.name });
}
console.log(`candidates to fetch: ${targets.length}`);

const fetched = [], misses = [], softFails = [];
let n = 0;
for (const { id, name } of targets) {
    if (cache[name]) continue; // resumable: already fetched on a prior run
    const res = await get(`https://api.scryfall.com/cards/named?exact=${encodeURIComponent(name)}`);
    if (res === null) { softFails.push(`${id} ("${name}")`); continue; } // transient — rerun to retry
    if (!res.ok) { misses.push(`${id} ("${name}")`); await sleep(120); continue; }
    const card = await res.json();
    // resolve the face matching this def's name (DFC/adventure/split back faces)
    let entry;
    const face = card.card_faces?.find((f) => f.name === name);
    if (face) {
        entry = { ...trimFace(face), cmc: card.cmc, colors: card.colors ?? [], color_identity: card.color_identity ?? [], layout: card.layout, keywords: card.keywords ?? [], full_name: card.name };
    } else {
        entry = { ...trimFace(card), cmc: card.cmc, colors: card.colors ?? card.card_faces?.[0]?.colors ?? [], color_identity: card.color_identity ?? [], layout: card.layout, keywords: card.keywords ?? [], ...(card.card_faces ? { card_faces: card.card_faces.map(trimFace) } : {}) };
    }
    cache[name] = entry;
    fetched.push(`${id}: ${entry.oracle_text.slice(0, 50).replace(/\n/g, ' ')}`);
    if (++n % 10 === 0) { writeFileSync(CACHE, JSON.stringify(cache, null, 1) + '\n'); console.log(`  … ${n} fetched (checkpoint)`); }
    await sleep(300);
}

writeFileSync(CACHE, JSON.stringify(cache, null, 1) + '\n');
console.log(`\nFETCHED ${fetched.length}:`);
console.log(fetched.join('\n'));
console.log(`\nMISSES ${misses.length} (exact 404 — not Scryfall cards / engine constructs):`);
console.log(misses.join('\n'));
if (softFails.length) { console.log(`\nSOFT-FAILS ${softFails.length} (transient — rerun to retry):`); console.log(softFails.join('\n')); }
