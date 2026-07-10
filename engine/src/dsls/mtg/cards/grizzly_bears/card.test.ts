import { MState, makeState, readyCreature, declareAttackers, declareBlockers, act, calculatePower, calculateToughness, hasKeyword } from '../../tests/harness.js';

describe('Grizzly Bears — vanilla 2/2 green', () => {
    it('is a 2/2 with no abilities', () => {
        const s = makeState({ battlefield: { player_1: [readyCreature('b1', 'grizzly_bears')], player_2: [] } });
        const bear = s.fields.battlefield.player_1!.find(c => c.id === 'b1')!;
        expect(calculatePower(s, bear)).toBe(2);
        expect(calculateToughness(s, bear)).toBe(2);
        expect(hasKeyword(s, bear, 'flying')).toBe(false);
        expect(hasKeyword(s, bear, 'trample')).toBe(false);
    });

    it('trades evenly with another 2/2 in combat', () => {
        let s = makeState({
            activePlayerId: 'player_1', phaseId: 'combat_attackers',
            battlefield: { player_1: [readyCreature('a1', 'grizzly_bears')], player_2: [readyCreature('blocker', 'grizzly_bears')] },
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
