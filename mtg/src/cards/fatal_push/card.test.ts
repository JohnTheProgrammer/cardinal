import { MState, mtgCard, makeState, readyCreature, act, drainStack } from '../../tests/harness.js';

describe('Fatal Push', () => {
    it('destroys a mana value 2 creature without revolt', () => {
        let s = makeState({
            floating: { player_1: 'B' },
            hand: { player_1: [mtgCard('fp', 'fatal_push')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('bear', 'grizzly_bears')] }, // MV 2
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'fp', targets: ['bear'] });
        expect(cast.error).toBeUndefined();
        s = drainStack(cast.state);
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'bear')).toBe(false);
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'bear')).toBe(true);
    });

    it('does NOT destroy a mana value 3 creature without revolt', () => {
        let s = makeState({
            floating: { player_1: 'B' },
            hand: { player_1: [mtgCard('fp', 'fatal_push')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('hb', 'hullbreacher')] }, // MV 3
        });
        s = drainStack(act(s, 'CAST_SPELL', 'player_1', { cardId: 'fp', targets: ['hb'] }).state);
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'hb')).toBe(true); // survives
    });

    it('Revolt: with a permanent having left under your control this turn, destroys up to MV 4', () => {
        let s = makeState({
            floating: { player_1: 'B' },
            hand: { player_1: [mtgCard('fp', 'fatal_push')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('hb', 'hullbreacher')] }, // MV 3
        });
        s = { ...s, counters: { ...s.counters, permanents_left_this_turn: { ...s.counters.permanents_left_this_turn, player_1: 1 } } };
        s = drainStack(act(s, 'CAST_SPELL', 'player_1', { cardId: 'fp', targets: ['hb'] }).state);
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'hb')).toBe(false); // now destroyed
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'hb')).toBe(true);
    });
});
