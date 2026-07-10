import { MState, makeState, readyCreature, declareAttackers, declareBlockers, act, calculatePower, calculateToughness } from '../../tests/harness.js';

describe('Insect token — 1/1 green vanilla', () => {
    it('is a 1/1 green Insect', () => {
        const s = makeState({ battlefield: { player_1: [readyCreature('i1', 'green_insect_token')], player_2: [] } });
        const insect = s.fields.battlefield.player_1!.find(c => c.id === 'i1')!;
        expect(calculatePower(s, insect)).toBe(1);
        expect(calculateToughness(s, insect)).toBe(1);
    });

    it('trades evenly with another 1/1 in combat', () => {
        let s = makeState({
            activePlayerId: 'player_1', phaseId: 'combat_attackers',
            battlefield: { player_1: [readyCreature('a1', 'green_insect_token')], player_2: [readyCreature('blocker', 'human_token')] },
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
