// Phase-0 guardrail for the cards.ts → per-card split.
//
// Emits the SERIALIZABLE surface of the authored MTG registry, sorted by id, so
// the split can be proven behavior-neutral: run before, run after each batch,
// diff. Functions (resolveEffect, trigger handles, validateTargets) can't be
// serialized — but the surface below is enough to catch the mechanical risks of
// a 683-card move: a dropped card, a renamed key, or a snake_case collision.
//
// Run (uses the sibling original repo's tsx while the copy has no node_modules):
//   /home/computer/Code/card-game-engine/node_modules/.bin/tsx \
//     /home/computer/Code/cardinal/engine/scripts/snapshot-mtg-registry.mjs
//
// Writes: ../src/tests/fixtures/mtg-registry.baseline.json (relative to this file)

import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mtgCards } from '../src/dsls/mtg/cards.js';

const here = dirname(fileURLToPath(import.meta.url));
const outDir = join(here, '..', 'src', 'tests', 'fixtures');
const outFile = join(outDir, 'mtg-registry.baseline.json');

const ids = Object.keys(mtgCards).sort();
const cards = {};
for (const id of ids) {
    const c = mtgCards[id];
    const surface = {
        id: c.id,
        name: c.name,
        types: c.types ?? null,
        supertypes: c.supertypes ?? null,
        subtypes: c.subtypes ?? null,
        manaCost: c.manaCost ?? null,
        text: c.text ?? null,
        abilityKeys: Object.keys(c.abilities ?? {}).sort(),
        manaAbilityKeys: Object.keys(c.manaAbilities ?? {}).sort(),
        triggerKeys: Object.keys(c.triggers ?? {}).sort(),
    };
    cards[id] = surface;
}

const snapshot = { count: ids.length, ids, cards };
mkdirSync(outDir, { recursive: true });
writeFileSync(outFile, JSON.stringify(snapshot, null, 2) + '\n');
console.log(`wrote ${outFile}`);
console.log(`count: ${ids.length}`);
