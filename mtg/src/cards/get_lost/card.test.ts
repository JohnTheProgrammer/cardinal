import { MState, mtgCard, makeState, readyCreature, act, drainStack } from '../../tests/harness.js';

describe('Get Lost', () => {
    it('destroys a target creature and its controller creates two Map tokens', () => {
        let s = makeState({
            floating: { player_1: 'CW' },
            hand: { player_1: [mtgCard('gl', 'get_lost')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('bear', 'grizzly_bears')] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'gl', targets: ['bear'] });
        expect(cast.error).toBeUndefined();
        s = drainStack(cast.state);
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'bear')).toBe(false);
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'bear')).toBe(true);
        // Its controller (p2) creates the Maps, NOT the caster.
        const maps = s.fields.battlefield.player_2!.filter(c => c.entityId === 'map_token');
        expect(maps).toHaveLength(2);
        expect(s.fields.battlefield.player_1!.filter(c => c.entityId === 'map_token')).toHaveLength(0);
    });

    it('can also target an enchantment or a planeswalker (not just a creature)', () => {
        let s = makeState({
            floating: { player_1: 'CW' },
            hand: { player_1: [mtgCard('gl', 'get_lost')], player_2: [] },
            battlefield: { player_1: [], player_2: [{ ...mtgCard('ench', 'fastbond'), counters: {} }] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'gl', targets: ['ench'] });
        expect(cast.error).toBeUndefined();
        s = drainStack(cast.state);
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'ench')).toBe(false);
        expect(s.fields.battlefield.player_2!.filter(c => c.entityId === 'map_token')).toHaveLength(2);
    });

    it('cannot target a land or other non-creature/enchantment/planeswalker permanent', () => {
        const s = makeState({
            floating: { player_1: 'CW' },
            hand: { player_1: [mtgCard('gl', 'get_lost')], player_2: [] },
            battlefield: { player_1: [], player_2: [{ ...mtgCard('ln', 'forest'), counters: { tapped: false } }] },
        });
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'gl', targets: ['ln'] }).error).toBeDefined();
    });
});
