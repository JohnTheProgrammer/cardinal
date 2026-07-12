import { MState, makeState, readyCreature, declareAttackers, declareBlockers, act, hasKeyword, calculatePower, calculateToughness } from '../../tests/harness.js';

describe('Golem token — 3/3 colorless with trample', () => {
    it('is a 3/3 with trample', () => {
        const s = makeState({ battlefield: { player_1: [readyCreature('g1', 'golem_trample_token')], player_2: [] } });
        const golem = s.fields.battlefield.player_1!.find(c => c.id === 'g1')!;
        expect(calculatePower(s, golem)).toBe(3);
        expect(calculateToughness(s, golem)).toBe(3);
        expect(hasKeyword(s, golem, 'trample')).toBe(true);
    });

    it('tramples 2 excess damage over a 1-toughness blocker to the defending player', () => {
        let s = makeState({
            activePlayerId: 'player_1', phaseId: 'combat_attackers',
            health: { player_1: 20, player_2: 20 },
            battlefield: { player_1: [readyCreature('a1', 'golem_trample_token')], player_2: [readyCreature('blocker', 'human_token')] }, // 1/1
        });
        s = declareAttackers(s, 'player_1', ['a1']).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = declareBlockers(s, 'player_2', [{ blockerId: 'blocker', attackerId: 'a1' }]).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // -> assign_combat_damage (trampler + blocker)
        expect(s.fields.pending_choices[0]!.entityId).toBe('assign_combat_damage');
        // Lethal (1) to the blocker, the remaining 2 tramples to the defender.
        const assign = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { assignments: { a1: { blocker: 1, player_2: 2 } } } });
        expect(assign.error).toBeUndefined();
        s = assign.state;
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'blocker')).toBe(false); // 1 lethal assigned, dies
        expect(s.counters.health.player_2).toBe(18); // remaining 2 tramples over
    });
});
