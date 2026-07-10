import { MState, makeState, readyCreature, act, declareAttackers, calculatePower, calculateToughness, hasKeyword } from '../../tests/harness.js';

describe('Boo token — legendary 1/1 red Hamster with trample and haste', () => {
    it('is a 1/1 Legendary Hamster with trample and haste', () => {
        const s = makeState({ battlefield: { player_1: [{ ...readyCreature('boo', 'boo_token'), counters: { tapped: false, summoningSickness: true, damage: 0 } }], player_2: [] } });
        const boo = s.fields.battlefield.player_1!.find(c => c.id === 'boo')!;
        expect(calculatePower(s, boo)).toBe(1);
        expect(calculateToughness(s, boo)).toBe(1);
        expect(hasKeyword(s, boo, 'trample')).toBe(true);
        expect(hasKeyword(s, boo, 'haste')).toBe(true);
    });

    it('haste lets it attack despite summoning sickness', () => {
        const s = makeState({
            activePlayerId: 'player_1', phaseId: 'combat_attackers',
            battlefield: { player_1: [{ ...readyCreature('boo', 'boo_token'), counters: { tapped: false, summoningSickness: true, damage: 0 } }], player_2: [] },
        });
        expect(declareAttackers(s, 'player_1', ['boo']).error).toBeUndefined();
    });
});
