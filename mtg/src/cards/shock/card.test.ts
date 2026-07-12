import { makeState, mtgCard, readyCreature, act } from '../../tests/harness.js';

describe('Shock — 2 damage to any target', () => {
    it('deals 2 damage to a creature, killing a 1/1', () => {
        let s = makeState({
            floating: { player_1: 'R' },
            hand: { player_1: [mtgCard('shk', 'shock')] },
            battlefield: { player_1: [], player_2: [readyCreature('sailor', 'spectral_sailor')] },
        });
        const res = act(s, 'CAST_SPELL', 'player_1', { cardId: 'shk', targets: ['sailor'] });
        expect(res.error).toBeUndefined();
        s = res.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves, SBA sweeps
        expect(s.fields.battlefield.player_2).toHaveLength(0);
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'sailor')).toBe(true);
    });

    it('deals 2 damage to a player (any target includes players)', () => {
        let s = makeState({
            floating: { player_1: 'R' },
            hand: { player_1: [mtgCard('shk', 'shock')] },
            health: { player_1: 20, player_2: 20 },
        });
        const res = act(s, 'CAST_SPELL', 'player_1', { cardId: 'shk', targets: ['player_2'] });
        expect(res.error).toBeUndefined();
        s = res.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.counters.health.player_2).toBe(18);
    });

    it('rejects a land as a target (not a legal "any target")', () => {
        let s = makeState({
            floating: { player_1: 'R' },
            hand: { player_1: [mtgCard('shk', 'shock')] },
            battlefield: { player_1: [], player_2: [mtgCard('sw', 'swamp')] },
        });
        const res = act(s, 'CAST_SPELL', 'player_1', { cardId: 'shk', targets: ['sw'] });
        expect(res.error).toBeDefined();
    });
});
