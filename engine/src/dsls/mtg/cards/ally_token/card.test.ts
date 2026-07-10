import { MState, makeState, mtgCard, readyCreature, act, declareAttackers, declareBlockers, calculatePower, calculateToughness, hasKeyword } from '../../tests/harness.js';

describe('Ally token — vanilla 1/1 white Ally', () => {
    it('is a 1/1 white Ally with no abilities', () => {
        const s = makeState({
            battlefield: { player_1: [readyCreature('a1', 'ally_token')], player_2: [] },
        });
        const ally = s.fields.battlefield.player_1!.find(c => c.id === 'a1')!;
        expect(calculatePower(s, ally)).toBe(1);
        expect(calculateToughness(s, ally)).toBe(1);
        expect(hasKeyword(s, ally, 'flying')).toBe(false);
    });

    it('can attack for 1 and trades evenly with another 1/1', () => {
        let s = makeState({
            activePlayerId: 'player_1', phaseId: 'combat_attackers',
            battlefield: {
                player_1: [readyCreature('a1', 'ally_token')],
                player_2: [readyCreature('blocker', 'ally_token')],
            },
        });
        s = declareAttackers(s, 'player_1', ['a1']).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // -> declare blockers
        s = declareBlockers(s, 'player_2', [{ blockerId: 'blocker', attackerId: 'a1' }]).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // combat damage
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'a1')).toBe(false); // died
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'blocker')).toBe(false); // died
    });
});
