import { MState, makeState, readyCreature, act, declareAttackers, declareBlockers, calculatePower, calculateToughness } from '../../tests/harness.js';

describe('Cat Warrior token — 2/1 white Cat Warrior', () => {
    it('is a 2/1 white Cat Warrior', () => {
        const s = makeState({ battlefield: { player_1: [readyCreature('cw', 'cat_warrior_token')], player_2: [] } });
        const cw = s.fields.battlefield.player_1!.find(c => c.id === 'cw')!;
        expect(calculatePower(s, cw)).toBe(2);
        expect(calculateToughness(s, cw)).toBe(1);
    });

    it('trades with another 2/1 in combat (both die)', () => {
        let s = makeState({
            activePlayerId: 'player_1', phaseId: 'combat_attackers',
            battlefield: {
                player_1: [readyCreature('cw', 'cat_warrior_token')],
                player_2: [readyCreature('blocker', 'cat_warrior_token')],
            },
        });
        s = declareAttackers(s, 'player_1', ['cw']).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = declareBlockers(s, 'player_2', [{ blockerId: 'blocker', attackerId: 'cw' }]).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // damage
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'cw')).toBe(false);
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'blocker')).toBe(false);
    });
});
