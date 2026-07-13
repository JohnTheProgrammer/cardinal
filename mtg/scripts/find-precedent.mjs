#!/usr/bin/env node
/**
 * find-precedent.mjs — "has any implemented card done something like this?"
 *
 * Ranks the 700-card implemented pool by oracle-text similarity to a query:
 * card names normalized to ~, reminder text stripped, scored by shared
 * 3-word shingles (with the matching phrases shown, so you can see WHICH
 * clause has precedent). Bespoke cards (hooks.ts) are flagged — their hooks
 * are the implementation to crib from; data cards show the fields used.
 *
 * Usage:
 *   node scripts/find-precedent.mjs "If a source you control would deal noncombat damage"
 *   node scripts/find-precedent.mjs --card some_draft_id     (uses its oracle.json)
 *
 * Half of THE TWO-SEARCH RULE (mtg/CLAUDE.md) — the other half is grepping
 * reports/mechanics-index.md for the concept nouns.
 */
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const CARDS = join(__dirname, '../src/cards');

const args = process.argv.slice(2);
let query;
if (args[0] === '--card') {
    const o = JSON.parse(readFileSync(join(CARDS, args[1], 'oracle.json'), 'utf8'));
    query = `${o.name}\n${o.oracle_text ?? ''}`;
} else {
    query = args.join(' ');
}
if (!query?.trim()) {
    console.error('Usage: find-precedent.mjs "<oracle text>" | --card <id>');
    process.exit(1);
}

function normalize(text, name) {
    let t = text.toLowerCase();
    if (name) {
        t = t.replaceAll(name.toLowerCase(), '~');
        const short = name.split(',')[0].toLowerCase();
        if (short.length > 3) t = t.replaceAll(short, '~');
    }
    return t
        .replace(/\([^)]*\)/g, ' ')            // reminder text
        .replace(/\bthis (creature|land|artifact|enchantment|saga|spell|card)\b/g, '~')
        .replace(/[^a-z0-9~{}/+-]+/g, ' ')
        .replace(/\s+/g, ' ').trim();
}

const shingles = (t, n = 3) => {
    const w = t.split(' ');
    const out = new Set();
    for (let i = 0; i + n <= w.length; i++) out.add(w.slice(i, i + n).join(' '));
    return out;
};

const qNorm = normalize(query);
const qSh = shingles(qNorm);
if (qSh.size === 0) { console.error('Query too short for 3-word shingles.'); process.exit(1); }

const results = [];
for (const d of readdirSync(CARDS, { withFileTypes: true })) {
    if (!d.isDirectory()) continue;
    const op = join(CARDS, d.name, 'oracle.json');
    if (!existsSync(op)) continue;
    let o; try { o = JSON.parse(readFileSync(op, 'utf8')); } catch { continue; }
    // Unimplemented drafts aren't precedents — their oracle is just the query's twin.
    if (!existsSync(join(CARDS, d.name, 'card.json')) && !existsSync(join(CARDS, d.name, 'card.ts'))) continue;
    const text = (o.oracle_text ?? '').trim();
    if (!text) continue;
    const sh = shingles(normalize(text, o.name));
    const hits = [...qSh].filter(s => sh.has(s));
    if (hits.length === 0) continue;
    // Collapse overlapping shingles into readable phrases.
    const phrases = [];
    for (const h of hits) {
        const last = phrases[phrases.length - 1];
        if (last && h.split(' ').slice(0, 2).join(' ') === last.split(' ').slice(-2).join(' ')) {
            phrases[phrases.length - 1] = last + ' ' + h.split(' ')[2];
        } else phrases.push(h);
    }
    results.push({
        id: d.name,
        score: hits.length / Math.sqrt(sh.size),
        bespoke: existsSync(join(CARDS, d.name, 'hooks.ts')) ? 'hooks' : (existsSync(join(CARDS, d.name, 'card.ts')) ? 'card.ts' : 'data'),
        phrases: phrases.slice(0, 3),
    });
}
results.sort((a, b) => b.score - a.score);
if (results.length === 0) {
    console.log('No implemented card shares a 3-word phrase with the query — genuinely novel text (still grep mechanics-index.md for the concept).');
} else {
    console.log(`Precedents for: "${query.slice(0, 80)}${query.length > 80 ? '…' : ''}"\n`);
    for (const r of results.slice(0, 10)) {
        console.log(`  ${r.id}  [${r.bespoke}]`);
        for (const p of r.phrases) console.log(`      · "${p}"`);
    }
}
