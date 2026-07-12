import { makeState, mtgCard, act, readyCreature } from '../../tests/harness.js';

describe('Suplex', () => {
    it('mode 1: deals 3 damage and exiles the creature instead of letting it die', () => {
        let s = makeState({
            floating: { player_1: '1R', player_2: '' },
            hand: { player_1: [mtgCard('sp', 'suplex')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('bear', 'grizzly_bears')] }, // 2/2, dies to 3
        });
        const res = act(s, 'CAST_SPELL', 'player_1', { cardId: 'sp', method: 'slam', targets: ['bear'] });
        expect(res.error).toBeUndefined();
        s = res.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // Suplex resolves
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'bear')).toBe(false);
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'bear')).toBe(false); // NOT the graveyard
        expect(s.fields.exile.player_2!.some(c => c.id === 'bear')).toBe(true); // exiled instead
    });

    it('mode 1: a creature that survives 3 damage is NOT exiled', () => {
        let s = makeState({
            floating: { player_1: '1R', player_2: '' },
            hand: { player_1: [mtgCard('sp', 'suplex')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('big', 'emeritus_of_abundance')] }, // 3/4, survives 3 damage
        });
        const res = act(s, 'CAST_SPELL', 'player_1', { cardId: 'sp', method: 'slam', targets: ['big'] });
        expect(res.error).toBeUndefined();
        s = res.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'big')).toBe(true); // still alive
        expect(s.fields.exile.player_2!.some(c => c.id === 'big')).toBe(false);
        const survivor = s.fields.battlefield.player_2!.find(c => c.id === 'big')!;
        expect(survivor.counters?.damage).toBe(3);
    });

    it('mode 2: exiles a target artifact instead of dealing damage', () => {
        let s = makeState({
            floating: { player_1: '1R', player_2: '' },
            hand: { player_1: [mtgCard('sp', 'suplex')], player_2: [] },
            battlefield: { player_1: [], player_2: [{ ...mtgCard('ring', 'sol_ring'), counters: { tapped: false } }] },
        });
        const res = act(s, 'CAST_SPELL', 'player_1', { cardId: 'sp', method: 'toss', targets: ['ring'] });
        expect(res.error).toBeUndefined();
        s = res.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'ring')).toBe(false);
        expect(s.fields.exile.player_2!.some(c => c.id === 'ring')).toBe(true);
    });

    it('mode 2 cannot target a creature (must be an artifact)', () => {
        const s = makeState({
            floating: { player_1: '1R', player_2: '' },
            hand: { player_1: [mtgCard('sp', 'suplex')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('bear', 'grizzly_bears')] },
        });
        const res = act(s, 'CAST_SPELL', 'player_1', { cardId: 'sp', method: 'toss', targets: ['bear'] });
        expect(res.error).toBeDefined();
    });
});
