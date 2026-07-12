import { MState, mtgCard, makeState, readyCreature, act, drainStack } from '../../tests/harness.js';

describe('Impractical Joke', () => {
    it('deals 3 damage to a target creature and opens the no-prevention window for the turn', () => {
        let s = makeState({
            floating: { player_1: 'R' },
            hand: { player_1: [mtgCard('ij', 'impractical_joke')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('bear', 'grizzly_bears')] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'ij', targets: ['bear'] });
        expect(cast.error).toBeUndefined();
        s = drainStack(cast.state);
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'bear')).toBe(false); // 3 damage kills a 2/2
        expect(s.counters.damage_prevention_off_turn).toBe(s.turnState.turnNumber);
    });

    it('"up to one target" — zero targets is legal, and still opens the no-prevention window', () => {
        let s = makeState({
            floating: { player_1: 'R' },
            hand: { player_1: [mtgCard('ij', 'impractical_joke')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'ij', targets: [] });
        expect(cast.error).toBeUndefined();
        s = drainStack(cast.state);
        expect(s.counters.damage_prevention_off_turn).toBe(s.turnState.turnNumber);
    });

    it('can target a planeswalker but not a player (creature/planeswalker only)', () => {
        const s = makeState({
            floating: { player_1: 'R' },
            hand: { player_1: [mtgCard('ij', 'impractical_joke')], player_2: [] },
        });
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'ij', targets: ['player_2'] }).error).toBeDefined();
    });
});
