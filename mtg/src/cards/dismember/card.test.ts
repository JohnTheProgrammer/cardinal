// Per-card oracle test, co-located with the card def.
import { makeState, mtgCard, readyCreature, act, calculatePower, calculateToughness } from '../../tests/harness.js';

describe('Dismember — target creature gets -5/-5 until end of turn', () => {
    it('shrinks a creature by -5/-5, killing a small one via the 0-toughness SBA', () => {
        let s = makeState({
            floating: { player_1: 'CBB', player_2: '' }, // {1}{B/P}{B/P} paid in black
            hand: { player_1: [mtgCard('dis', 'dismember')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('mystic', 'elvish_mystic')] }, // 1/1
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'dis', targets: ['mystic'] });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'mystic')).toBe(true);
    });

    it('the {B/P} pips can be paid entirely with life instead of mana', () => {
        let s = makeState({
            floating: { player_1: 'C', player_2: '' }, // only the {1} generic floats
            health: { player_1: 20, player_2: 20 },
            hand: { player_1: [mtgCard('dis', 'dismember')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('etali', 'etali_primal_sickness')] }, // 11/11
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'dis', targets: ['etali'], payment: { phyrexianLife: 2 } });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        expect(s.counters.health.player_1).toBe(16); // 2 pips × 2 life
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        const etali = s.fields.battlefield.player_2!.find(c => c.id === 'etali')!;
        expect(calculatePower(s, etali as Parameters<typeof calculatePower>[1])).toBe(6);   // 11-5
        expect(calculateToughness(s, etali as Parameters<typeof calculateToughness>[1])).toBe(6); // 11-5, still alive
    });
});
