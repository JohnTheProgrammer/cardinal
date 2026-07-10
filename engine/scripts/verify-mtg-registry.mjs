// Verify the AUTHORED MTG registry surface against the Phase-0 baseline. Run
// after each cards.ts-split batch: any drift (dropped card, renamed key,
// collision, changed printed field) fails loudly.
//
// Imports the authored registry directly (cards.js today; repoint to
// cards/index.js once the assembler owns it) — NOT the mtg index, which would
// trigger the DSL's runtime registration of ability/choice templates and
// inflate the count past the authored set.
//
//   npx tsx scripts/verify-mtg-registry.mjs

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { mtgCards } from '../src/dsls/mtg/cards/index.js';

const here = dirname(fileURLToPath(import.meta.url));
const baseline = JSON.parse(readFileSync(join(here, '..', 'src', 'tests', 'fixtures', 'mtg-registry.baseline.json'), 'utf8'));

function surface(c) {
    return {
        id: c.id, name: c.name,
        types: c.types ?? null, supertypes: c.supertypes ?? null, subtypes: c.subtypes ?? null,
        manaCost: c.manaCost ?? null, text: c.text ?? null,
        abilityKeys: Object.keys(c.abilities ?? {}).sort(),
        manaAbilityKeys: Object.keys(c.manaAbilities ?? {}).sort(),
        triggerKeys: Object.keys(c.triggers ?? {}).sort(),
    };
}

const liveIds = Object.keys(mtgCards).sort();
const baseIds = baseline.ids;
const problems = [];

const missing = baseIds.filter(id => !mtgCards[id]);
const added = liveIds.filter(id => !baseline.cards[id]);
if (missing.length) problems.push(`DROPPED (${missing.length}): ${missing.slice(0, 20).join(', ')}`);
if (added.length) problems.push(`UNEXPECTED NEW (${added.length}): ${added.slice(0, 20).join(', ')}`);

for (const id of baseIds) {
    if (!mtgCards[id]) continue;
    const a = JSON.stringify(baseline.cards[id]);
    const b = JSON.stringify(surface(mtgCards[id]));
    if (a !== b) problems.push(`CHANGED ${id}:\n    was  ${a}\n    now  ${b}`);
}

console.log(`baseline: ${baseline.count} cards   live: ${liveIds.length} cards`);
if (problems.length) {
    console.error(`\n❌ registry drift (${problems.length}):\n` + problems.slice(0, 30).join('\n'));
    process.exit(1);
}
console.log('✅ registry surface identical to baseline — no drift.');
