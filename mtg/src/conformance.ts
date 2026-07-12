// ─── MTG seat-fuzzer harness + coverage-deck chunker ─────────────────────────
// The @cardinal/mtg member of the cross-workspace conformance system: the full
// cube pool is sliced into legal 60-card decks by a deterministic index so
// repeated fuzz runs sweep different cards. The generic machinery (runMatch,
// runCampaign, repro-harvest) lives in @cardinal/engine; this module supplies
// the game-specific harness, exactly like engine/src/conformance/games.ts
// supplies HS/GA.

import { LocalMatchSession } from '@cardinal/engine/session/index.js';
import type { GameHarness } from '@cardinal/engine/simulation/seat-fuzzer.js';
import { blindChoiceTemplates } from '@cardinal/engine/conformance/games.js';
import type { HarnessResolver } from '@cardinal/engine/conformance/repro-harvest.js';

import { mtgDsl, buildMtgState, isDeckableMtgCard, validateMtgDeck } from './index.js';
import type { MtgCardDef } from './types.js';

const P1 = 'player_1';
const P2 = 'player_2';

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

/** Fixture resolver for MTG repro fixtures (repro-harvest's HarnessResolver). */
export const mtgHarnessFor: HarnessResolver = (fixture) => {
    if (fixture.game !== 'mtg') throw new Error(`mtgHarnessFor got a '${fixture.game}' fixture`);
    return mtgHarness(typeof fixture.harness.mtgDeckIndex === 'number' ? fixture.harness.mtgDeckIndex : 0);
};

/** Where MTG's harvested repro fixtures live (relative to the mtg/ workspace). */
export const MTG_REPRO_FIXTURE_DIR = 'src/tests/fixtures/repro';
