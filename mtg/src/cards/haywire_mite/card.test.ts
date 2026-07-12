import { MState, mtgCard, makeState, readyCreature, act, drainStack } from '../../tests/harness.js';

describe('Haywire Mite', () => {
    it('{G}, Sacrifice: exile target noncreature artifact or enchantment', () => {
        let s = makeState({
            floating: { player_1: 'G' },
            battlefield: {
                player_1: [readyCreature('hm', 'haywire_mite')],
                player_2: [{ ...mtgCard('ench', 'fastbond'), counters: {} }],
            },
        });
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'hm', abilityKey: 'disarm', targets: ['ench'] });
        expect(res.error).toBeUndefined();
        s = res.state;
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'hm')).toBe(false); // sacrificed as the cost
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.exile.player_2!.some(c => c.id === 'ench')).toBe(true);
    });

    it('cannot target a creature artifact (noncreature only)', () => {
        const s = makeState({
            floating: { player_1: 'G' },
            battlefield: {
                player_1: [readyCreature('hm', 'haywire_mite')],
                player_2: [readyCreature('other', 'haywire_mite')], // an artifact creature
            },
        });
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'hm', abilityKey: 'disarm', targets: ['other'] }).error).toBeDefined();
    });

    it('when it dies, its controller gains 2 life', () => {
        let s = makeState({
            floating: { player_1: 'CR' },
            health: { player_1: 15, player_2: 20 },
            hand: { player_1: [mtgCard('bolt', 'lightning_strike')], player_2: [] },
            battlefield: { player_1: [readyCreature('hm', 'haywire_mite')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'bolt', targets: ['hm'] });
        expect(cast.error).toBeUndefined();
        s = drainStack(cast.state);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'hm')).toBe(false);
        expect(s.counters.health.player_1).toBe(17); // gained 2 life on death
    });
});
