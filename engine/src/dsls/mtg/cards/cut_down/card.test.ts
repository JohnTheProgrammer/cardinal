// Per-card oracle test, co-located with the card def.
import { makeState, mtgCard, readyCreature, act } from '../../tests/harness.js';

describe('Cut Down — destroy target creature with total P+T 5 or less', () => {
    it('destroys a small creature (1/2, total 3 ≤ 5)', () => {
        let s = makeState({
            floating: { player_1: 'B', player_2: '' },
            hand: { player_1: [mtgCard('cd', 'cut_down')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('sailor', 'hired_claw')] }, // 1/2
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'cd', targets: ['sailor'] });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'sailor')).toBe(true);
    });

    it('rejects a creature whose total power+toughness exceeds 5', () => {
        const s = makeState({
            floating: { player_1: 'B', player_2: '' },
            hand: { player_1: [mtgCard('cd', 'cut_down')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('etali', 'etali_primal_sickness')] }, // 11/11
        });
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'cd', targets: ['etali'] }).error)
            .toMatch(/greater than 5/i);
    });
});
