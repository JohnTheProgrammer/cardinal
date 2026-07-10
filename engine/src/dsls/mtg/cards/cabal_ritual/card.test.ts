import { MState, mtgCard, makeState, act } from '../../tests/harness.js';

describe('Cabal Ritual — Add BBB, or BBBBB with threshold (7+ cards in graveyard)', () => {
    it('adds {B}{B}{B} with fewer than seven cards in the graveyard', () => {
        let s = makeState({
            floating: { player_1: 'CB', player_2: '' },
            hand: { player_1: [mtgCard('cr', 'cabal_ritual')], player_2: [] },
            graveyard: { player_1: Array.from({ length: 3 }, (_, i) => mtgCard(`g${i}`, 'island')), player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'cr' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves
        expect(s.counters.floating_mana.player_1).toBe('BBB');
    });

    it('threshold: adds {B}{B}{B}{B}{B} with seven or more cards in the graveyard', () => {
        let s = makeState({
            floating: { player_1: 'CB', player_2: '' },
            hand: { player_1: [mtgCard('cr', 'cabal_ritual')], player_2: [] },
            graveyard: { player_1: Array.from({ length: 7 }, (_, i) => mtgCard(`g${i}`, 'island')), player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'cr' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves
        expect(s.counters.floating_mana.player_1).toBe('BBBBB');
    });
});
