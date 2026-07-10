import { MState, makeState, readyCreature, declareAttackers, act, hasKeyword, calculatePower, calculateToughness } from '../../tests/harness.js';

describe('Golem token — 3/3 colorless with flying', () => {
    it('is a 3/3 with flying', () => {
        const s = makeState({ battlefield: { player_1: [readyCreature('g1', 'golem_flying_token')], player_2: [] } });
        const golem = s.fields.battlefield.player_1!.find(c => c.id === 'g1')!;
        expect(calculatePower(s, golem)).toBe(3);
        expect(calculateToughness(s, golem)).toBe(3);
        expect(hasKeyword(s, golem, 'flying')).toBe(true);
    });

    it('is unblockable by a non-flying, non-reach ground creature', () => {
        let s = makeState({
            activePlayerId: 'player_1', phaseId: 'combat_attackers',
            battlefield: { player_1: [readyCreature('a1', 'golem_flying_token')], player_2: [readyCreature('blocker', 'grizzly_bears')] },
        });
        s = declareAttackers(s, 'player_1', ['a1']).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // declare blockers
        const blockRes = act(s, 'SUBMIT_CHOICE', 'player_2', { answer: { blocks: [{ blockerId: 'blocker', attackerId: 'a1' }] } });
        expect(blockRes.error).toBeDefined(); // grounded blocker can't block flying
    });
});
