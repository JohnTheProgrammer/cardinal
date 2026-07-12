import { MState, makeState, mtgCard, readyCreature, act } from '../../tests/harness.js';

describe('Swords to Plowshares — exile a creature, life = its power', () => {
    it('exiles the target (not destroy) and gives ITS CONTROLLER life equal to its power', () => {
        // Skeleton token is a printed 4/1 — controller (p2) should gain 4 life.
        let s: MState = makeState({
            floating: { player_1: 'W', player_2: '' },
            health: { player_1: 20, player_2: 20 },
            hand: { player_1: [mtgCard('stp', 'swords_to_plowshares')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('skel', 'skeleton_token')] },
        });
        const res = act(s, 'CAST_SPELL', 'player_1', { cardId: 'stp', targets: ['skel'] });
        expect(res.error).toBeUndefined();
        s = res.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        const resolve = act(s, 'EXCHANGE_PRIORITY', 'player_2');
        expect(resolve.error).toBeUndefined();
        s = resolve.state;
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'skel')).toBe(false);
        expect(s.fields.exile.player_2!.some(c => c.id === 'skel')).toBe(true);
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'skel')).toBe(false); // exile, not destroy
        expect(s.counters.health.player_2).toBe(24); // controller (not caster) gains life = power (4)
        expect(s.counters.health.player_1).toBe(20); // caster gains nothing
    });

    it('gives life to the target\'s controller equal to its printed power (a 1/1 gains 1)', () => {
        let s: MState = makeState({
            floating: { player_1: 'W', player_2: '' },
            health: { player_1: 20, player_2: 20 },
            hand: { player_1: [mtgCard('stp', 'swords_to_plowshares')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('sol', 'soldier_token')] },
        });
        const res = act(s, 'CAST_SPELL', 'player_1', { cardId: 'stp', targets: ['sol'] });
        expect(res.error).toBeUndefined();
        s = res.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        const resolve = act(s, 'EXCHANGE_PRIORITY', 'player_2');
        expect(resolve.error).toBeUndefined();
        s = resolve.state;
        expect(s.counters.health.player_2).toBe(21);
        expect(s.fields.exile.player_2!.some(c => c.id === 'sol')).toBe(true);
    });
});
