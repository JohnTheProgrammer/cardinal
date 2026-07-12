// ─── Seat-fuzzer game harnesses (engine builtin games) ───────────────────────
// One `GameHarness` per ENGINE-workspace game. HS/GA use their builtin
// decklists (random GA/HS deck construction is out of scope — GA needs a
// level-0 champion and a 60/12 split; those aren't what this census is
// measuring). Game workspaces bring their own harnesses: @cardinal/mtg's
// coverage-deck chunker lives in mtg/src/conformance.ts.

import { LocalMatchSession } from '../session/index.js';
import type { GameHarness } from '../simulation/seat-fuzzer.js';

import { hearthstoneDsl, buildHearthstoneState } from '../dsls/hearthstone/index.js';
import { MAGE_DECK, PALADIN_DECK } from '../dsls/hearthstone/decks.js';
import {
    grandArchiveDsl, buildGrandArchiveState,
    LORRAINE_STARTER, RAI_STARTER,
} from '../dsls/grand-archive/index.js';

const P1 = 'player_1';
const P2 = 'player_2';

/** The choice TEMPLATE ids in a DSL that DECLARE a decision-information opt-out
 *  (a `blindIds` justification on their def). The seat-fuzzer skips these in its
 *  params-id VISIBILITY check; the conformance test reports them (count + ids +
 *  reason) read straight off the defs. Empty for every game today. */
export function blindChoiceTemplates(dsl: { cards?: Record<string, any> }): Set<string> {
    const out = new Set<string>();
    for (const def of Object.values(dsl.cards ?? {})) {
        const t: unknown = def.types ?? (def.type ? [def.type] : []);
        const isChoice = Array.isArray(t) ? t.includes('choice') : t === 'choice';
        if (isChoice && typeof def.blindIds === 'string' && def.blindIds.length > 0) out.add(def.id);
    }
    return out;
}

// ─── Hearthstone ─────────────────────────────────────────────────────────────

export function hearthstoneHarness(): GameHarness {
    return {
        game: 'hearthstone',
        // End-turn is how HS advances; deprioritizing it makes the driver spend
        // its plays first, then end — it's still forced when nothing else offers.
        passActionTypes: new Set(['HEARTHSTONE_END_TURN']),
        createSession(seed) {
            const session = new LocalMatchSession({
                dsl: hearthstoneDsl,
                initialState: buildHearthstoneState({
                    seed,
                    decks: { [P1]: [...MAGE_DECK], [P2]: [...PALADIN_DECK] },
                    heroPowers: { [P1]: 'fireblast', [P2]: 'reinforce' },
                }),
            });
            return {
                session, players: [P1, P2],
                deckTemplates: new Set<string>([...MAGE_DECK, ...PALADIN_DECK]),
                blindChoiceTemplates: blindChoiceTemplates(hearthstoneDsl),
            };
        },
    };
}

// ─── Grand Archive ───────────────────────────────────────────────────────────

export function grandArchiveHarness(): GameHarness {
    return {
        game: 'grand-archive',
        passActionTypes: new Set(['EXCHANGE_PRIORITY']),
        createSession(seed) {
            const session = new LocalMatchSession({
                dsl: grandArchiveDsl,
                initialState: buildGrandArchiveState({
                    seed,
                    decks: {
                        [P1]: { main: [...LORRAINE_STARTER.main], material: [...LORRAINE_STARTER.material] },
                        [P2]: { main: [...RAI_STARTER.main], material: [...RAI_STARTER.material] },
                    },
                }),
            });
            const appeared = new Set<string>([
                ...LORRAINE_STARTER.main, ...LORRAINE_STARTER.material,
                ...RAI_STARTER.main, ...RAI_STARTER.material,
            ]);
            return { session, players: [P1, P2], deckTemplates: appeared, blindChoiceTemplates: blindChoiceTemplates(grandArchiveDsl) };
        },
    };
}

/** The engine's builtin-game harnesses (jest suite + campaign script).
 *  Game workspaces append their own (mtgHarness lives in @cardinal/mtg). */
export function engineHarnesses(): GameHarness[] {
    return [hearthstoneHarness(), grandArchiveHarness()];
}
