import { MState, mtgCard, makeState, readyCreature, act, drainStack } from '../../tests/harness.js';

describe('Flame Slash', () => {
    it('deals 4 damage to target creature', () => {
        let s = makeState({
            floating: { player_1: 'R' },
            hand: { player_1: [mtgCard('fs', 'flame_slash')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('bear', 'grizzly_bears')] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'fs', targets: ['bear'] });
        expect(cast.error).toBeUndefined();
        s = drainStack(cast.state);
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'bear')).toBe(false); // 4 damage kills a 2/2
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'bear')).toBe(true);
    });

    it('cannot target a player (creature-only)', () => {
        const s = makeState({
            floating: { player_1: 'R' },
            hand: { player_1: [mtgCard('fs', 'flame_slash')], player_2: [] },
        });
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'fs', targets: ['player_2'] }).error).toBeDefined();
    });
});
