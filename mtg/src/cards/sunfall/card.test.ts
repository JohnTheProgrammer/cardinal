import { makeState, mtgCard, act, readyCreature } from '../../tests/harness.js';

describe('Sunfall', () => {
    it('exiles all creatures (bypassing indestructible, since it exiles rather than destroys) and incubates X = creatures exiled', () => {
        let s = makeState({
            floating: { player_1: '111WW', player_2: '' },
            hand: { player_1: [mtgCard('sf', 'sunfall')], player_2: [] },
            battlefield: {
                player_1: [readyCreature('c1', 'grizzly_bears')],
                player_2: [readyCreature('c2', 'grizzly_bears'), readyCreature('c3', 'etali_primal_sickness')], // etali is indestructible
            },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'sf' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // Sunfall resolves
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'c1')).toBe(false);
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'c2')).toBe(false);
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'c3')).toBe(false); // exile bypasses indestructible
        expect(s.fields.exile.player_1!.some(c => c.id === 'c1')).toBe(true);
        expect(s.fields.exile.player_2!.some(c => c.id === 'c2')).toBe(true);
        expect(s.fields.exile.player_2!.some(c => c.id === 'c3')).toBe(true);
        const token = s.fields.battlefield.player_1!.find(c => c.entityId === 'incubator_token');
        expect(token).toBeDefined();
        expect(token!.counters?.plus1).toBe(3); // X = 3 creatures exiled
    });

    it('mints no incubator token when no creatures are on the battlefield', () => {
        let s = makeState({
            floating: { player_1: '111WW', player_2: '' },
            hand: { player_1: [mtgCard('sf', 'sunfall')], player_2: [] },
            battlefield: { player_1: [], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'sf' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.battlefield.player_1!.some(c => c.entityId === 'incubator_token')).toBe(false);
    });
});
