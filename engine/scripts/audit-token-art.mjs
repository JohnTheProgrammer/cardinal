#!/usr/bin/env node
// ─── Token-art audit: MINTING SITES vs assets/mtg (dogfood batch 3) ──────────
// Sandstorm Salvager's plain 3/3 golem had no art while Triplicate Titan's
// three keyworded golems did — the earlier audit checked art FILES for wrong
// content but never enumerated which template ids the DSL actually MINTS.
// This walks every mintCreatureTokens/mintAttachedToken/token-template literal
// in src/dsls/mtg and asserts `assets/mtg/<id>.jpg` exists (or the id is in
// the deliberate-procedural allowlist). Run: node scripts/audit-token-art.mjs
// Exit 1 on missing art. Skips (exit 0, warning) when assets/ isn't fetched.
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const cardsDir = join(here, '..', 'src', 'dsls', 'mtg', 'cards');
const assetsDir = join(here, '..', '..', 'assets', 'mtg');

// Tokens that intentionally use the procedural frame (no official art asset).
const PROCEDURAL_OK = new Set([
    // (add ids here deliberately — each is a reviewed decision, not a miss)
]);

if (!existsSync(assetsDir)) {
    console.log('assets/mtg not fetched on this machine — audit skipped (run scripts/fetch-mtg-art.mjs first).');
    process.exit(0);
}

const minted = new Set();
const visit = (dir) => {
    for (const e of readdirSync(dir, { withFileTypes: true })) {
        const p = join(dir, e.name);
        if (e.isDirectory()) { visit(p); continue; }
        if (!e.name.endsWith('.ts') || e.name.endsWith('.test.ts')) continue;
        const src = readFileSync(p, 'utf8');
        // mintCreatureTokens(state, '<id>', …) / mintAttachedToken(…, '<id>', …)
        for (const m of src.matchAll(/mint(?:Creature|Attached)Tokens?\s*\(\s*[^,]+,\s*'([a-z0-9_]+)'/g)) minted.add(m[1]);
        // token card dirs are also templates a client can render — include any
        // *_token/_emblem card def ids referenced as mint literals elsewhere.
    }
};
visit(cardsDir);

// Every *_token card DIR is renderable too — a def without art AND without a
// mint site is dead data, but a def WITH a mint site must have art.
const missing = [];
for (const id of [...minted].sort()) {
    if (PROCEDURAL_OK.has(id)) continue;
    if (!existsSync(join(assetsDir, `${id}.jpg`))) missing.push(id);
}

if (missing.length) {
    console.error(`MISSING TOKEN ART (${missing.length}):`);
    for (const id of missing) console.error(`  assets/mtg/${id}.jpg  ← minted in src/dsls/mtg`);
    console.error('Fetch an art crop (scryfall t:token search) or add the id to PROCEDURAL_OK deliberately.');
    process.exit(1);
}
console.log(`token art audit: ${minted.size} minted templates, all covered (or deliberately procedural).`);
