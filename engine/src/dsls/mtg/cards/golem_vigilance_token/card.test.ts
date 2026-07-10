import { MState, makeState, readyCreature, declareAttackers, act, hasKeyword, calculatePower, calculateToughness } from '../../tests/harness.js';

describe('Golem token — 3/3 colorless with vigilance', () => {
    it('is a 3/3 with vigilance', () => {
        const s = makeState({ battlefield: { player_1: [readyCreature('g1', 'golem_vigilance_token')], player_2: [] } });
        const golem = s.fields.battlefield.player_1!.find(c => c.id === 'g1')!;
        expect(calculatePower(s, golem)).toBe(3);
        expect(calculateToughness(s, golem)).toBe(3);
        expect(hasKeyword(s, golem, 'vigilance')).toBe(true);
    });

    it('does NOT tap when it attacks (vigilance)', () => {
        let s = makeState({
            activePlayerId: 'player_1', phaseId: 'combat_attackers',
            battlefield: { player_1: [readyCreature('a1', 'golem_vigilance_token')], player_2: [] },
        });
        const res = declareAttackers(s, 'player_1', ['a1']);
        expect(res.error).toBeUndefined();
        s = res.state;
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'a1')!.counters?.tapped).toBe(false);
    });
});
