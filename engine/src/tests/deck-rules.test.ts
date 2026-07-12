// ─── DSL-exported deck validation + host-boundary enforcement ────────────────
// Decks are not an engine concept: validators are plain module exports of each
// game, receiving a player's full deck config (multi-deck native — GA's
// main+material fits the same signature). Enforcement happens at the host
// boundary when a factory opts in (`validateDecks: true`); synthetic test
// decks pass through untouched by default. MTG's twin of this suite lives in
// @cardinal/mtg (mtg/src/tests/deck-rules.test.ts).

import { validateHearthstoneDeck, buildHearthstoneState } from '../dsls/hearthstone/index.js';
import { MAGE_DECK, HEARTHSTONE_DECKS } from '../dsls/hearthstone/decks.js';

describe('exported deck validators (engine builtin games)', () => {
    it('accepts every builtin deck', () => {
        for (const d of HEARTHSTONE_DECKS) expect(validateHearthstoneDeck({ main: d.cards })).toBe(true);
    });

    it('rejects wrong sizes and a missing main deck', () => {
        expect(validateHearthstoneDeck({ main: MAGE_DECK.slice(0, 29) })).toMatch(/minimum is 30/);
        expect(validateHearthstoneDeck({ main: [...MAGE_DECK, 'wisp'] })).toMatch(/maximum is 30/);
    });

    it('rejects copy violations', () => {
        const threeWisps = [...MAGE_DECK.slice(0, 27), 'wisp', 'wisp', 'wisp'];
        expect(validateHearthstoneDeck({ main: threeWisps })).toMatch(/copies/);
    });

    it('rejects undeckable and unknown templates', () => {
        expect(validateHearthstoneDeck({ main: [...MAGE_DECK.slice(0, 28), 'the_coin', 'the_coin'] })).toMatch(/cannot be included/);
        expect(validateHearthstoneDeck({ main: [...MAGE_DECK.slice(0, 28), 'nope', 'nope'] })).toMatch(/Unknown card/);
    });

    it('enforcement is OPT-IN at the host boundary (the factory)', () => {
        const short = { player_1: MAGE_DECK.slice(0, 5), player_2: MAGE_DECK.slice(0, 5) };
        // default: synthetic decks welcome (the entire test suite relies on this)
        expect(() => buildHearthstoneState({ seed: 's', decks: short })).not.toThrow();
        // opted in: the validator's verdict becomes a hard failure
        expect(() => buildHearthstoneState({ seed: 's', decks: short, validateDecks: true }))
            .toThrow(/Illegal deck for player_1.*minimum is 30/);
    });
});
