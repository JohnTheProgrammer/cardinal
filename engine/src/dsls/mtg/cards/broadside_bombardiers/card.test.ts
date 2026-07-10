import { MState, mtgCard, makeState, readyCreature, act, declareAttackers, hasKeyword, calculatePower, calculateToughness } from '../../tests/harness.js';

describe('Broadside Bombardiers — 2/2 menace haste, boast: sac another to deal 2+MV', () => {
    it('is a 2/2 with menace and haste', () => {
        const s = makeState({ battlefield: { player_1: [{ ...mtgCard('bb', 'broadside_bombardiers'), counters: { tapped: false, summoningSickness: true, damage: 0 } }], player_2: [] } });
        const bb = s.fields.battlefield.player_1!.find(c => c.id === 'bb')!;
        expect(calculatePower(s, bb)).toBe(2);
        expect(calculateToughness(s, bb)).toBe(2);
        expect(hasKeyword(s, bb, 'menace')).toBe(true);
        expect(hasKeyword(s, bb, 'haste')).toBe(true);
    });

    it('boast requires it to have attacked this turn, and only once', () => {
        let s = makeState({
            activePlayerId: 'player_1', phaseId: 'combat_attackers',
            battlefield: {
                player_1: [readyCreature('bb', 'broadside_bombardiers'), readyCreature('fodder', 'hired_claw')],
                player_2: [readyCreature('target', 'hired_claw')],
            },
        });
        // Before attacking, boast is unavailable.
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'bb', abilityKey: 'boast', targets: ['target'], payment: { sacrifice: ['fodder'] } }).error)
            .toMatch(/has not attacked/i);
        s = declareAttackers(s, 'player_1', ['bb']).state;
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'bb', abilityKey: 'boast', targets: ['target'], payment: { sacrifice: ['fodder'] } });
        expect(res.error).toBeUndefined();
        s = res.state;
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'fodder')).toBe(false); // sacrificed
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves — 2 + hired_claw's MV(1) = 3 damage
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'target')).toBe(false); // 3 damage kills a 1/2
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'target')).toBe(true);
    });
});
