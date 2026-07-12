// Per-card oracle test, co-located with the card def.
import { makeState, mtgCard, act } from '../../tests/harness.js';

describe('Dark Ritual — Add {B}{B}{B}', () => {
    it('resolves to add BBB on top of any already-floating mana', () => {
        let s = makeState({
            floating: { player_1: 'B', player_2: '' },
            hand: { player_1: [mtgCard('ritual', 'dark_ritual')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'ritual' });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        expect(s.counters.floating_mana.player_1).toBe(''); // B spent on the {B} cost
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves
        expect(s.counters.floating_mana.player_1).toBe('BBB');
    });
});
