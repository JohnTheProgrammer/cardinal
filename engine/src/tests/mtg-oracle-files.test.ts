// Guard: every MTG card carries an `oracle.json` SOURCE-OF-TRUTH file next to
// its `card.ts`, in a uniform shape, and coherent with the def. Regenerate with
// `tsx scripts/generate-card-oracle.mjs` when this goes red (a new card, or a
// def whose printed text changed). This is the first leg of the per-card
// "oracle + impl + test" contract — it does not run the rules engine, so it is
// cheap even across the whole pool.

import { readFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { mtgCards } from '../dsls/mtg/cards/index.js';
import { cardKind } from '../dsls/mtg/types.js';

const cardsDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'dsls', 'mtg', 'cards');
const ids = Object.keys(mtgCards);

describe('every MTG card has an oracle.json source-of-truth file', () => {
    it.each(ids)('%s: oracle.json exists, is well-shaped, and matches the def', (id) => {
        const p = join(cardsDir, id, 'oracle.json');
        expect(existsSync(p)).toBe(true);
        const o = JSON.parse(readFileSync(p, 'utf8'));
        const def = mtgCards[id]!;
        // uniform shape + identity ties the file to its card
        expect(o.id).toBe(id);
        expect(o.name).toBe(def.name);
        expect(typeof o.type_line).toBe('string');
        expect(typeof o.mana_cost).toBe('string');
        expect(typeof o.oracle_text).toBe('string');
        // oracle text is FETCHED from Scryfall, never synthesized from the def.
        // Real cards must be 'scryfall'; only tokens/emblems/engine constructs
        // (which have no Scryfall card) use the other tags. 'def' is forbidden.
        expect(['scryfall', 'token', 'emblem', 'internal']).toContain(o.source);
        // The source tag must COHERE with cardKind, the classification
        // chokepoint (types.ts) — no more hand-maintained name lists. In
        // particular a REAL card ('card' kind) tagged 'internal' is a card
        // whose Scryfall fetch is missing — run
        // `tsx scripts/fetch-missing-oracle.mjs` then regenerate.
        const kindBySource = { scryfall: 'card', token: 'token', emblem: 'system', internal: 'system' };
        expect(cardKind(def)).toBe(kindBySource[o.source as keyof typeof kindBySource]);
        // a card that PRINTS rules text must carry it here (catches the
        // split/adventure/DFC "text lives on faces" regression class)
        if ((def.text ?? '').trim()) {
            expect(o.oracle_text.trim().length).toBeGreaterThan(0);
        }
    });
});
