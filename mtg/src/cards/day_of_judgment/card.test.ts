// Per-card oracle test, co-located with the card def.
import { makeState, mtgCard, readyCreature, act } from '../../tests/harness.js';

describe('Day of Judgment — Destroy all creatures', () => {
    it('destroys every creature on both sides, leaves noncreatures', () => {
        let s = makeState({
            floating: { player_1: 'CCWW', player_2: '' },
            hand: { player_1: [mtgCard('doj', 'day_of_judgment')], player_2: [] },
            battlefield: {
                player_1: [readyCreature('mine', 'hired_claw'), { ...mtgCard('map', 'expedition_map'), counters: { tapped: false } }],
                player_2: [readyCreature('theirs', 'elvish_mystic')],
            },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'doj' });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'mine')).toBe(true);
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'theirs')).toBe(true);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'map')).toBe(true); // artifact survives
    });

    // Indestructible creatures are unaffected (destroy, not exile/sac).
    it('does not destroy an indestructible creature', () => {
        let s = makeState({
            floating: { player_1: 'CCWW', player_2: '' },
            hand: { player_1: [mtgCard('doj', 'day_of_judgment')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('etali', 'etali_primal_sickness')] }, // indestructible
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'doj' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'etali')).toBe(true);
    });
});
