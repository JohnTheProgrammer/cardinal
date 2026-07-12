// ─── MTG deck validation + host-boundary enforcement ─────────────────────────
// @cardinal/mtg twin of the engine's deck-rules suite: validateMtgDeck is a
// plain module export; buildMtgState enforces it only when `validateDecks:
// true` (synthetic test decks pass untouched by default).

import { validateMtgDeck, buildMtgState } from '../index.js';
import { BLUE_TEMPO, RED_AGGRO, MTG_DECKS } from '../decks.js';

describe('MTG exported deck validator', () => {
    it('accepts every builtin deck', () => {
        for (const d of MTG_DECKS) expect(validateMtgDeck({ main: d.cards })).toBe(true);
    });

    it('has no minimum deck size, but requires a main deck', () => {
        expect(validateMtgDeck({ main: BLUE_TEMPO.slice(0, 59) })).toBe(true);
        expect(validateMtgDeck({})).toMatch(/missing/);
    });

    it('rejects copy violations, honors the basic-land exemption', () => {
        // 20 Islands in Blue Tempo are >4 copies and legal (Basic exemption)
        expect(validateMtgDeck({ main: BLUE_TEMPO })).toBe(true);
        const fiveShocks = [...RED_AGGRO.filter(c => c !== 'shock'), 'shock', 'shock', 'shock', 'shock', 'shock'];
        expect(validateMtgDeck({ main: fiveShocks })).toMatch(/copies of 'Shock'/);
    });

    it('rejects undeckable templates (cardKind gate)', () => {
        expect(validateMtgDeck({ main: [...BLUE_TEMPO.slice(0, 56), 'faerie_token', 'faerie_token', 'faerie_token', 'faerie_token'] })).toMatch(/cannot be included/);
    });

    it('enforcement is OPT-IN at the host boundary (the factory)', () => {
        expect(() => buildMtgState({ seed: 's', decks: { player_1: [...BLUE_TEMPO], player_2: [...RED_AGGRO] }, validateDecks: true }))
            .not.toThrow();
    });
});
