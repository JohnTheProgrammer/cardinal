// Per-card oracle test, co-located with the card def.
import { makeState, mtgCard, readyCreature, act } from '../../tests/harness.js';

describe('Damnation — Destroy all creatures', () => {
    it('destroys every creature on both sides', () => {
        let s = makeState({
            floating: { player_1: 'CCBB', player_2: '' },
            hand: { player_1: [mtgCard('damnation', 'damnation')], player_2: [] },
            battlefield: {
                player_1: [readyCreature('mine', 'hired_claw')],
                player_2: [readyCreature('a', 'hired_claw'), readyCreature('b', 'elvish_mystic')],
            },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'damnation' });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.battlefield.player_1 ?? []).toHaveLength(0);
        expect(s.fields.battlefield.player_2 ?? []).toHaveLength(0);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'mine')).toBe(true);
        expect(s.fields.graveyard.player_2!.map(c => c.id).sort()).toEqual(['a', 'b']);
    });

    it('leaves noncreature permanents untouched', () => {
        let s = makeState({
            floating: { player_1: 'CCBB', player_2: '' },
            hand: { player_1: [mtgCard('damnation', 'damnation')], player_2: [] },
            battlefield: { player_1: [{ ...mtgCard('map', 'expedition_map'), counters: { tapped: false } }], player_2: [readyCreature('a', 'hired_claw')] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'damnation' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'map')).toBe(true);
    });
});
