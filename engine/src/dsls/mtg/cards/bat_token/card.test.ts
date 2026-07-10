import { MState, makeState, readyCreature, act, declareAttackers, declareBlockers, calculatePower, calculateToughness, hasKeyword } from '../../tests/harness.js';

describe('Bat token — 1/1 flying black Bat', () => {
    it('is a 1/1 flying black Bat', () => {
        const s = makeState({ battlefield: { player_1: [readyCreature('bat', 'bat_token')], player_2: [] } });
        const bat = s.fields.battlefield.player_1!.find(c => c.id === 'bat')!;
        expect(calculatePower(s, bat)).toBe(1);
        expect(calculateToughness(s, bat)).toBe(1);
        expect(hasKeyword(s, bat, 'flying')).toBe(true);
    });

    it('a ground creature (no flying/reach) cannot block it in combat', () => {
        let s = makeState({
            activePlayerId: 'player_1', phaseId: 'combat_attackers',
            battlefield: {
                player_1: [readyCreature('bat', 'bat_token')],
                player_2: [readyCreature('grounded', 'hired_claw')],
            },
        });
        s = declareAttackers(s, 'player_1', ['bat']).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // -> declare blockers
        const block = declareBlockers(s, 'player_2', [{ blockerId: 'grounded', attackerId: 'bat' }]);
        expect(block.error).toMatch(/flying|reach/i);
    });
});
