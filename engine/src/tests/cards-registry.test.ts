// Coverage guard for the per-card-module split: every cards/<id>/ directory
// must have a card.ts AND be registered in the assembled mtgCards. A card moved
// to its own module but not wired into cards/index.ts (a forgotten import line)
// fails here instead of silently vanishing from the registry.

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

    test.each(cardDirs)('cards/%s has a card.ts and is registered in mtgCards', (id) => {
        expect(existsSync(join(cardsDir, id, 'card.ts'))).toBe(true);
        expect(mtgCards[id]).toBeDefined();
        expect(mtgCards[id]!.id).toBe(id);
    });
});
