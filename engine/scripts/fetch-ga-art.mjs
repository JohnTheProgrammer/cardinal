// Fetch Grand Archive card images from api.gatcg.com into
// src/dsls/grand-archive/assets/, named by our DSL template ids
// (assets/<id>.jpg). Run: node scripts/fetch-ga-art.mjs
//
// Card images © Weebs of the Shore, served by the public GATCG index —
// local development only; do not redistribute. The API 403s default
// user agents (project memory) — always send a UA. Existing files are
// skipped, so rerun freely after rate-limit hiccups.
//
// GA has no separate art-crop asset, so we store the FULL card render and
// let the client crop/frame as it likes (assets/<id>.jpg = full card).

import { mkdirSync, writeFileSync, existsSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(root, '../assets/grand-archive');
mkdirSync(OUT, { recursive: true });

const HEADERS = {
  'User-Agent': 'card-game-engine-dev/0.1 (local development)',
  Accept: 'application/json,image/jpeg,*/*',
};

// Choice templates and other pseudo-entries with no printed card.
const SKIP_TYPES = new Set(['choice', 'ability']);

// Template ids → printed names, straight from the DSL source (same trick as
// the MTG fetcher — no TS loader needed for a script).
const cardsTs = readFileSync(join(root, 'src/dsls/grand-archive/cards.ts'), 'utf8');
// names may be single- OR double-quoted (apostrophes: "Spirit's Blessing")
const defs = [...cardsTs.matchAll(/id: '([a-z_0-9]+)',\s*name: (?:'([^']+)'|"([^"]+)"),\s*type: '([a-z]+)'/g)]
  .map(m => ({ id: m[1], name: m[2] ?? m[3], type: m[4] }))
  .filter(d => !SKIP_TYPES.has(d.type));

console.log(`fetching art for ${defs.length} GA cards`);

const sleep = ms => new Promise(r => setTimeout(r, ms));

async function search(name) {
  const url = `https://api.gatcg.com/cards/search?name=${encodeURIComponent(name)}`;
  const res = await fetch(url, { headers: HEADERS });
  if (!res.ok) throw new Error(`search ${res.status}`);
  const body = await res.json();
  const rows = body?.data ?? body ?? [];
  // exact name match preferred; else first hit
  const hit = rows.find(r => (r.name ?? '').toLowerCase() === name.toLowerCase()) ?? rows[0];
  const edition = hit?.editions?.[0] ?? hit?.result_editions?.[0];
  const img = edition?.image ?? hit?.image;
  if (!img) return null;
  return img.startsWith('http') ? img : `https://api.gatcg.com${img.startsWith('/') ? '' : '/'}${img}`;
}

let ok = 0, missed = 0, skipped = 0;
for (const { id, name } of defs) {
  const dest = join(OUT, `${id}.jpg`);
  if (existsSync(dest)) {
    skipped++;
    continue;
  }
  try {
    const imgUrl = await search(name);
    if (!imgUrl) {
      console.log(`miss   ${id} ('${name}') — no image in the index`);
      missed++;
      continue;
    }
    const img = await fetch(imgUrl, { headers: HEADERS });
    if (!img.ok) throw new Error(`image ${img.status}`);
    writeFileSync(dest, Buffer.from(await img.arrayBuffer()));
    console.log(`ok     ${id}`);
    ok++;
  } catch (e) {
    console.log(`error  ${id} ('${name}') — ${e.message} (rerun later; existing files are skipped)`);
    missed++;
  }
  await sleep(250); // be a polite guest
}
console.log(`done: ${ok} fetched, ${skipped} already present, ${missed} missed`);
