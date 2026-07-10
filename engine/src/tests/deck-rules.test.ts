// ─── DSL-exported deck validation + host-boundary enforcement ────────────────
// Decks are not an engine concept: validators are plain module exports of each
// game (`validateHearthstoneDeck` / `validateMtgDeck`), receiving a player's
// full deck config (multi-deck native — GA's main+material fits the same
// signature). Enforcement happens at the host boundary when a factory opts in
// (`validateDecks: true`); synthetic test decks pass through untouched by
// default.

import { validateHearthstoneDeck, buildHearthstoneState } from '../dsls/hearthstone/index.js';
import { MAGE_DECK, HEARTHSTONE_DECKS } from '../dsls/hearthstone/decks.js';
import { validateMtgDeck, buildMtgState } from '../dsls/mtg/index.js';
import { BLUE_TEMPO, RED_AGGRO, MTG_DECKS } from '../dsls/mtg/decks.js';

describe('exported deck validators', () => {
    it('accepts every builtin deck of both games', () => {
        for (const d of HEARTHSTONE_DECKS) expect(validateHearthstoneDeck({ main: d.cards })).toBe(true);
        for (const d of MTG_DECKS) expect(validateMtgDeck({ main: d.cards })).toBe(true);
    });

    it('rejects wrong sizes and a missing main deck', () => {
        expect(validateHearthstoneDeck({ main: MAGE_DECK.slice(0, 29) })).toMatch(/minimum is 30/);
        expect(validateHearthstoneDeck({ main: [...MAGE_DECK, 'wisp'] })).toMatch(/maximum is 30/);
        // MTG has no minimum deck size — a short deck is legal
        expect(validateMtgDeck({ main: BLUE_TEMPO.slice(0, 59) })).toBe(true);
        expect(validateMtgDeck({})).toMatch(/missing/);
    });

    it('rejects copy violations, honors the basic-land exemption', () => {
        const threeWisps = [...MAGE_DECK.slice(0, 27), 'wisp', 'wisp', 'wisp'];
        expect(validateHearthstoneDeck({ main: threeWisps })).toMatch(/copies/);
        // 20 Islands in Blue Tempo are >4 copies and legal (Basic exemption)
        expect(validateMtgDeck({ main: BLUE_TEMPO })).toBe(true);
        const fiveShocks = [...RED_AGGRO.filter(c => c !== 'shock'), 'shock', 'shock', 'shock', 'shock', 'shock'];
        expect(validateMtgDeck({ main: fiveShocks })).toMatch(/copies of 'Shock'/);
    });

    it('rejects undeckable and unknown templates', () => {
        expect(validateHearthstoneDeck({ main: [...MAGE_DECK.slice(0, 28), 'the_coin', 'the_coin'] })).toMatch(/cannot be included/);
        expect(validateMtgDeck({ main: [...BLUE_TEMPO.slice(0, 56), 'faerie_token', 'faerie_token', 'faerie_token', 'faerie_token'] })).toMatch(/cannot be included/);
        expect(validateHearthstoneDeck({ main: [...MAGE_DECK.slice(0, 28), 'nope', 'nope'] })).toMatch(/Unknown card/);
    });

    it('enforcement is OPT-IN at the host boundary (the factory)', () => {
        const short = { player_1: MAGE_DECK.slice(0, 5), player_2: MAGE_DECK.slice(0, 5) };
        // default: synthetic decks welcome (the entire test suite relies on this)
        expect(() => buildHearthstoneState({ seed: 's', decks: short })).not.toThrow();
        // opted in: the validator's verdict becomes a hard failure
        expect(() => buildHearthstoneState({ seed: 's', decks: short, validateDecks: true }))
            .toThrow(/Illegal deck for player_1.*minimum is 30/);
        expect(() => buildMtgState({ seed: 's', decks: { player_1: [...BLUE_TEMPO], player_2: [...RED_AGGRO] }, validateDecks: true }))
            .not.toThrow();
    });
});
