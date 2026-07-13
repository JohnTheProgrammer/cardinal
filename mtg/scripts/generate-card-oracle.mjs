// Generate `oracle.json` (the per-card SOURCE OF TRUTH) into every
// `src/cards/<id>/` directory. Run via tsx:
//
//   ../node_modules/.bin/tsx scripts/generate-card-oracle.mjs
//
// Each file has a uniform shape mirroring Scryfall's bulk data:
//   { id, name, mana_cost, type_line, oracle_text, source, ...(scryfall extras) }
// When the card's name resolves in docs/mtg-oracle.json (the Scryfall cube
// snapshot) that authoritative entry is copied verbatim (source:"scryfall").
// Otherwise the same shape is synthesized from the live card def
// (source:"def") — covers tokens, emblems, system pseudo-entities, and cards
// added after the snapshot. The card def's `text` field stays the presentation
// mirror; a jest guard (mtg-oracle-files.test.ts) asserts the two agree.

import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mtgCards } from '../src/cards/index.ts';
import { cardKind, hasCardType } from '../src/types.ts';

const here = dirname(fileURLToPath(import.meta.url));
const cardsDir = join(here, '..', 'src', 'cards');
const scryfall = JSON.parse(readFileSync(join(here, '..', 'docs', 'mtg-oracle.json'), 'utf8'));

const cap = (w) => w.length ? w[0].toUpperCase() + w.slice(1) : w;

/** Compact def mana cost ('1BR', 'W/U') → Scryfall brace notation ('{1}{B}{R}'). */
function toBraces(mc) {
    if (mc == null || mc === '') return '';
    if (mc.includes('{')) return mc;
    const out = [];
    for (let i = 0; i < mc.length;) {
        const ch = mc[i];
        if (/\d/.test(ch)) { let j = i; while (j < mc.length && /\d/.test(mc[j])) j++; out.push(`{${mc.slice(i, j)}}`); i = j; }
        else if (mc[i + 1] === '/') { out.push(`{${mc.slice(i, i + 3)}}`); i += 3; }
        else { out.push(`{${ch}}`); i++; }
    }
    return out.join('');
}

/** Build a Scryfall-style type line from a def's type arrays. */
function typeLine(def) {
    const supers = (def.supertypes ?? []).map(cap);
    const types = (def.types ?? (def.type ? [def.type] : [])).map(cap);
    const subs = def.subtypes ?? [];
    const left = [...supers, ...types].join(' ');
    return subs.length ? `${left} — ${subs.join(' ')}` : left;
}

// Scryfall serves split/adventure/DFC rules text on card_faces; join them so a
// multi-face card's oracle_text is fully Scryfall-sourced (never the def).
const facesText = (hit) => (hit.card_faces ?? []).map((f) => (f.oracle_text ?? '').trim()).filter(Boolean).join('\n//\n');

const counts = { scryfall: 0, token: 0, emblem: 0, internal: 0 };
const emptyText = [];
for (const [id, def] of Object.entries(mtgCards)) {
    // Ingest-authoritative files: the Scryfall ingest pipeline writes per-card
    // oracle.json directly (source:"scryfall") for cards OUTSIDE the cube
    // cache — preserve those verbatim instead of downgrading them to
    // 'internal' (the cache is cube-era; it doesn't know Pioneer cards).
    {
        const existing = join(cardsDir, id, 'oracle.json');
        if (!scryfall[def.name] && existsSync(existing)) {
            try {
                const j = JSON.parse(readFileSync(existing, 'utf8'));
                if (j.source === 'scryfall') { counts.scryfall++; continue; }
            } catch { /* fall through to regeneration */ }
        }
    }
    // cardKind (types.ts) is the classification chokepoint; the finer
    // emblem-vs-internal split within 'system' comes from the declared type.
    const isEmblem = cardKind(def) === 'system' && hasCardType(def, 'emblem');
    const hit = scryfall[def.name];
    let record;
    if (cardKind(def) === 'token') {
        // Tokens are created by other cards; their text is defined by the maker,
        // not an independent Scryfall oracle. Marked honestly, never "scryfall".
        record = { id, name: def.name, mana_cost: toBraces(def.manaCost), type_line: typeLine(def), oracle_text: def.text ?? '', source: 'token' };
        counts.token++;
    } else if (isEmblem) {
        record = { id, name: def.name, mana_cost: '', type_line: typeLine(def), oracle_text: def.text ?? '', source: 'emblem' };
        counts.emblem++;
    } else if (hit) {
        record = { id, source: 'scryfall', ...hit };
        // Pin `name` to the def's canonical (front) name; keep the combined
        // "Front // Back" as `full_name`.
        if (hit.name !== def.name) { record.full_name = hit.name; record.name = def.name; }
        // Empty top-level oracle_text ⇒ multi-face; reconstruct from the faces.
        if (!(record.oracle_text ?? '').trim()) record.oracle_text = facesText(hit);
        counts.scryfall++;
    } else {
        // Not a Scryfall card — an engine pseudo-entity (a choice/trigger/system
        // construct). No oracle to fetch; marked internal, NOT synthesized.
        record = { id, name: def.name, mana_cost: '', type_line: typeLine(def), oracle_text: def.text ?? '', source: 'internal' };
        counts.internal++;
    }
    if (!(record.oracle_text ?? '').trim()) emptyText.push(id);
    writeFileSync(join(cardsDir, id, 'oracle.json'), JSON.stringify(record, null, 2) + '\n');
}

const total = counts.scryfall + counts.token + counts.emblem + counts.internal;
console.log(`wrote ${total} oracle.json (scryfall ${counts.scryfall}, token ${counts.token}, emblem ${counts.emblem}, internal ${counts.internal})`);
console.log(`empty oracle_text (${emptyText.length}): ${emptyText.slice(0, 60).join(', ')}`);
