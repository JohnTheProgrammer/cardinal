// Per-card oracle test, co-located with the card def.
// Oracle: "Take an extra turn after this one."
import { makeState, mtgCard, act, drainStack } from '../../tests/harness.js';

describe('Time Walk', () => {
    it('grants the CASTER an extra turn (extra_turns +1) on resolution', () => {
        let s = makeState({
            floating: { player_1: 'CU', player_2: '' },
            hand: { player_1: [mtgCard('tw', 'time_walk')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'tw' });
        expect(cast.error).toBeUndefined();
        s = drainStack(cast.state);
        expect(s.counters.extra_turns.player_1).toBe(1);
        expect(s.counters.extra_turns.player_2).toBe(0);
    });

    it('stacks additively — two resolutions grant two extra turns', () => {
        let s = makeState({
            floating: { player_1: 'CUCU', player_2: '' },
            hand: { player_1: [mtgCard('tw1', 'time_walk'), mtgCard('tw2', 'time_walk')], player_2: [] },
        });
        s = drainStack(act(s, 'CAST_SPELL', 'player_1', { cardId: 'tw1' }).state);
        expect(s.counters.extra_turns.player_1).toBe(1);
        s = drainStack(act(s, 'CAST_SPELL', 'player_1', { cardId: 'tw2' }).state);
        expect(s.counters.extra_turns.player_1).toBe(2);
    });
});
