import { MState, makeState, readyCreature, act, declareAttackers, declareBlockers, calculatePower, calculateToughness } from '../../tests/harness.js';

describe('Beast token — 4/4 green Beast', () => {
    it('is a 4/4 green Beast', () => {
        const s = makeState({ battlefield: { player_1: [readyCreature('beast', 'beast_token_44')], player_2: [] } });
        const beast = s.fields.battlefield.player_1!.find(c => c.id === 'beast')!;
        expect(calculatePower(s, beast)).toBe(4);
        expect(calculateToughness(s, beast)).toBe(4);
    });

    it('deals 4 combat damage unblocked', () => {
        let s = makeState({
            activePlayerId: 'player_1', phaseId: 'combat_attackers',
            battlefield: { player_1: [readyCreature('beast', 'beast_token_44')], player_2: [] },
        });
        s = declareAttackers(s, 'player_1', ['beast']).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // -> declare blockers
        s = declareBlockers(s, 'player_2', []).state; // no blocks
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // combat damage
        expect(s.counters.health.player_2).toBe(16);
    });
});
