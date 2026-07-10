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

const cardsDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'dsls', 'mtg', 'cards');
const ids = Object.keys(mtgCards);

// Engine pseudo-entities that have NO Scryfall card (choice/trigger/system
// constructs). Anything else tagged 'internal' is a real card missing its fetch.
const INTERNAL_CONSTRUCTS = new Set([
    'assign_combat_damage', 'cascade', 'cleanup_discard', 'copy_retarget', 'cycling_draw',
    'cycling_search', 'declare_attackers', 'declare_blockers', 'deferred_trigger', 'dig_bin',
    'dig_hand_bottom', 'fetch_land_search', 'legend_rule', 'madness_window',
    'miracle_cast', 'miracle_reveal', 'miracle_trigger', 'mulligan', 'order_triggers',
    'path_basic_search', 'pay_or_counter', 'shockland_entry', 'surveil', 'surveil_bin', 'ward_ransom',
]);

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
        // 'internal' is reserved for a KNOWN set of engine pseudo-entities
        // (choice/trigger/system constructs with no Scryfall card). A NEW real
        // card that wasn't fetched would land here and trip this — run
        // `tsx scripts/fetch-missing-oracle.mjs` then regenerate.
        if (o.source === 'internal') expect(INTERNAL_CONSTRUCTS.has(id)).toBe(true);
        // a card that PRINTS rules text must carry it here (catches the
        // split/adventure/DFC "text lives on faces" regression class)
        if ((def.text ?? '').trim()) {
            expect(o.oracle_text.trim().length).toBeGreaterThan(0);
        }
    });
});
