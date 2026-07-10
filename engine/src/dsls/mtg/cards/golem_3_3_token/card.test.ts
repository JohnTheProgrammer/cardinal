import { MState, makeState, readyCreature, declareAttackers, declareBlockers, act, calculatePower, calculateToughness, hasKeyword } from '../../tests/harness.js';

describe('Golem token — 3/3 colorless artifact creature, no keywords', () => {
    it('is a 3/3 colorless Golem with no evasion', () => {
        const s = makeState({ battlefield: { player_1: [readyCreature('g1', 'golem_3_3_token')], player_2: [] } });
        const golem = s.fields.battlefield.player_1!.find(c => c.id === 'g1')!;
        expect(calculatePower(s, golem)).toBe(3);
        expect(calculateToughness(s, golem)).toBe(3);
        expect(hasKeyword(s, golem, 'flying')).toBe(false);
        expect(hasKeyword(s, golem, 'trample')).toBe(false);
    });

    it('trades with another 3/3 in combat', () => {
        let s = makeState({
            activePlayerId: 'player_1', phaseId: 'combat_attackers',
            battlefield: { player_1: [readyCreature('a1', 'golem_3_3_token')], player_2: [readyCreature('blocker', 'golem_3_3_token')] },
        });
        s = declareAttackers(s, 'player_1', ['a1']).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = declareBlockers(s, 'player_2', [{ blockerId: 'blocker', attackerId: 'a1' }]).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'a1')).toBe(false);
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'blocker')).toBe(false);
    });
});
