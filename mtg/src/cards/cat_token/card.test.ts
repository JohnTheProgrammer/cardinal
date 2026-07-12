import { MState, makeState, readyCreature, act, declareAttackers, declareBlockers, calculatePower, calculateToughness } from '../../tests/harness.js';

describe('Cat token — 2/2 green Cat', () => {
    it('is a 2/2 green Cat', () => {
        const s = makeState({ battlefield: { player_1: [readyCreature('cat', 'cat_token')], player_2: [] } });
        const cat = s.fields.battlefield.player_1!.find(c => c.id === 'cat')!;
        expect(calculatePower(s, cat)).toBe(2);
        expect(calculateToughness(s, cat)).toBe(2);
    });

    it('deals 2 combat damage unblocked', () => {
        let s = makeState({
            activePlayerId: 'player_1', phaseId: 'combat_attackers',
            battlefield: { player_1: [readyCreature('cat', 'cat_token')], player_2: [] },
        });
        s = declareAttackers(s, 'player_1', ['cat']).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // -> declare blockers
        s = declareBlockers(s, 'player_2', []).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // damage
        expect(s.counters.health.player_2).toBe(18);
    });
});
