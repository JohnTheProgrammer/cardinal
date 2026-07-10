// ─── Seat-fuzzer game harnesses ──────────────────────────────────────────────
// One `GameHarness` per playable game, plus MTG's coverage-deck chunker: the
// full cube pool is sliced into legal 60-card decks by a deterministic index so
// repeated fuzz runs sweep different cards. HS/GA use their builtin decklists
// (random GA/HS deck construction is out of scope — GA needs a level-0 champion
// and a 60/12 split; those aren't what this census is measuring).

import { LocalMatchSession } from '../session/index.js';
import type { GameHarness } from '../simulation/seat-fuzzer.js';

import { mtgDsl, buildMtgState, isDeckableMtgCard, validateMtgDeck } from '../dsls/mtg/index.js';
import type { MtgCardDef } from '../dsls/mtg/types.js';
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

// ─── MTG coverage decks: chunk the cube pool into legal 60s by index ─────────

const BASICS = ['plains', 'island', 'swamp', 'mountain', 'forest'] as const;
const SPELLS_PER_DECK = 36; // distinct nonbasic deckable cards
const BASICS_PER_DECK = 24; // 60-card deck; ~5 of each basic → any colour castable

/** The cube's deckable NON-basic templates, id-sorted (deterministic order). */
function nonBasicPool(): string[] {
    const cards = Object.values(mtgDsl.cards!) as MtgCardDef[];
    return cards
        .filter(isDeckableMtgCard)
        .filter(c => !(c.supertypes ?? []).includes('Basic'))
        .map(c => c.id)
        .sort();
}
const NONBASIC_POOL = nonBasicPool();

/**
 * A legal 60-card coverage deck for slice `index`: a rotating window of
 * {@link SPELLS_PER_DECK} distinct nonbasic cards (singletons — max breadth per
 * run) plus an even 5-colour basic-land base. Consecutive indices barely
 * overlap, so a campaign sweeps the whole cube. Deterministic in `index`.
 */
export function mtgCoverageDeck(index: number): { cards: string[]; templates: Set<string> } {
    const pool = NONBASIC_POOL;
    const start = (index * SPELLS_PER_DECK) % pool.length;
    const spells: string[] = [];
    for (let i = 0; i < SPELLS_PER_DECK; i++) spells.push(pool[(start + i) % pool.length]!);
    const lands: string[] = [];
    for (let i = 0; i < BASICS_PER_DECK; i++) lands.push(BASICS[i % BASICS.length]!);
    const cards = [...spells, ...lands];
    return { cards, templates: new Set(cards) };
}

/** The MTG harness. Each match seed derives two DIFFERENT coverage decks so a
 *  single match already exercises ~72 distinct cards. `deckIndex` offsets the
 *  window per campaign run so repeated runs sweep new cards. */
export function mtgHarness(deckIndex = 0): GameHarness {
    return {
        game: 'mtg',
        passActionTypes: new Set(['EXCHANGE_PRIORITY']),
        createSession(seed) {
            const d1 = mtgCoverageDeck(deckIndex * 2);
            const d2 = mtgCoverageDeck(deckIndex * 2 + 1);
            // Sanity: coverage decks must be legal at the host boundary.
            const v1 = validateMtgDeck({ main: d1.cards });
            const v2 = validateMtgDeck({ main: d2.cards });
            if (v1 !== true) throw new Error(`illegal coverage deck ${deckIndex * 2}: ${v1}`);
            if (v2 !== true) throw new Error(`illegal coverage deck ${deckIndex * 2 + 1}: ${v2}`);
            const session = new LocalMatchSession({
                dsl: mtgDsl,
                initialState: buildMtgState({ seed, decks: { [P1]: d1.cards, [P2]: d2.cards } }),
            });
            const deckTemplates = new Set<string>([...d1.templates, ...d2.templates]);
            return { session, players: [P1, P2], deckTemplates, blindChoiceTemplates: blindChoiceTemplates(mtgDsl) };
        },
    };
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

/** The three harnesses used by the jest suite and the campaign script. */
export function allHarnesses(mtgDeckIndex = 0): GameHarness[] {
    return [mtgHarness(mtgDeckIndex), hearthstoneHarness(), grandArchiveHarness()];
}
