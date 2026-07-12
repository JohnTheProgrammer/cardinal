// Coverage guard for the per-card-module split: every cards/<id>/ directory
// must have a definition (card.ts, or card.json for the JSON card-data layer —
// see cardData.ts) AND be registered in the assembled mtgCards. A card moved
// to its own module but not wired into cards/index.ts (a forgotten import line)
// fails here instead of silently vanishing from the registry. A JSON card
// additionally must NOT still carry a card.ts (single source of truth).

import { readdirSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { mtgCards } from '../dsls/mtg/cards/index.js';

const cardsDir = join(dirname(fileURLToPath(import.meta.url)), '..', 'dsls', 'mtg', 'cards');

const cardDirs = readdirSync(cardsDir, { withFileTypes: true })
    .filter((d) => d.isDirectory() && d.name !== 'shared')
    .map((d) => d.name);

describe('mtg per-card module registry coverage', () => {
    test('there is at least one split-out card module', () => {
        expect(cardDirs.length).toBeGreaterThan(0);
    });

    test.each(cardDirs)('cards/%s has a definition and is registered in mtgCards', (id) => {
        const hasTs = existsSync(join(cardsDir, id, 'card.ts'));
        const hasJson = existsSync(join(cardsDir, id, 'card.json'));
        if (!hasTs && !hasJson && existsSync(join(cardsDir, id, 'card.draft.json'))) {
            // Scryfall-ingested draft awaiting a human (see ingest-scryfall.mjs):
            // deliberately unplayable — it must NOT be in the registry.
            expect(mtgCards[id]).toBeUndefined();
            return;
        }
        expect(hasTs || hasJson).toBe(true);
        expect(hasTs && hasJson).toBe(false);
        expect(mtgCards[id]).toBeDefined();
        expect(mtgCards[id]!.id).toBe(id);
    });

    // The TS quarantine RATCHET (2026-07 JSON migration): these are the only
    // card dirs allowed to keep a card.ts, each for a stated reason —
    // equipmentDef with function-valued opts, a local const shared across
    // fields, top-level spread mixins, cross-card imports, or a computed id.
    // The set may only SHRINK. A new card must be authored as
    // card.json [+ hooks.ts]; if the vocabulary can't express it, extend the
    // loader (a $mixin form, a new registry helper) — do NOT add to this list.
    const TS_HOLDOUTS = new Set([
        'astrologians_planisphere', 'cori_steel_cutter', 'face_down_creature',
        'fetch_land_search', 'kaldra_compleat', 'leyline_binding', 'nettlecyst',
        'order_triggers', 'path_basic_search', 'portable_hole', 'shadowspear',
        'skullclamp', 'surveil', 'surveil_bin', 'sword_of_the_meek', 'umezawas_jitte',
    ]);

    test('the card.ts quarantine only shrinks', () => {
        const tsDirs = cardDirs.filter((id) => existsSync(join(cardsDir, id, 'card.ts')));
        const newcomers = tsDirs.filter((id) => !TS_HOLDOUTS.has(id));
        expect(newcomers).toEqual([]);
    });
});
