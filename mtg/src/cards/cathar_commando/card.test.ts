import { MState, mtgCard, makeState, act, calculatePower, calculateToughness } from '../../tests/harness.js';

describe('Cathar Commando — 3/1 flash, {1} sac: destroy target artifact or enchantment', () => {
    it('is a 3/1 that can be flash-cast on the opponent\'s turn', () => {
        let s = makeState({
            activePlayerId: 'player_2', priority: 'player_1', phaseId: 'main1',
            floating: { player_1: 'CW', player_2: '' },
            hand: { player_1: [mtgCard('cc', 'cathar_commando')], player_2: [] },
        });
        const res = act(s, 'CAST_SPELL', 'player_1', { cardId: 'cc' });
        expect(res.error).toBeUndefined();
        s = res.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves
        const cc = s.fields.battlefield.player_1!.find(c => c.id === 'cc')!;
        expect(calculatePower(s, cc)).toBe(3);
        expect(calculateToughness(s, cc)).toBe(1);
    });

    it('{1}, sacrifice: destroys a target artifact', () => {
        let s = makeState({
            floating: { player_1: 'C', player_2: '' },
            battlefield: {
                player_1: [{ ...mtgCard('cc', 'cathar_commando'), counters: {} }],
                player_2: [{ ...mtgCard('mono', 'basalt_monolith'), counters: {} }],
            },
        });
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'cc', abilityKey: 'demolish', targets: ['mono'] });
        expect(res.error).toBeUndefined();
        s = res.state;
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'cc')).toBe(false); // sacrificed
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'mono')).toBe(false);
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'mono')).toBe(true);
    });

    it('cannot target a creature (only artifact or enchantment)', () => {
        const s = makeState({
            floating: { player_1: 'C', player_2: '' },
            battlefield: {
                player_1: [{ ...mtgCard('cc', 'cathar_commando'), counters: {} }],
                player_2: [{ ...mtgCard('claw', 'hired_claw'), counters: { tapped: false, summoningSickness: false, damage: 0 } }],
            },
        });
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'cc', abilityKey: 'demolish', targets: ['claw'] }).error).toBeDefined();
    });
});
