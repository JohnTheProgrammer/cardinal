// Per-card oracle test, co-located with the card def. Rogue is a plain token
// (no printed oracle text of its own) minted by Currency Converter's cash_out
// ability as "a 2/2 black Rogue creature token" — that's the source of truth
// for its stats/type/color since the token's own oracle.json is blank.
import { MState, makeState, readyCreature, act, drainStack, declareAttackers, declareBlockers, currentTypes, currentSubtypes, instanceColors } from '../../tests/harness.js';

describe('Rogue token — a 2/2 black Rogue creature token', () => {
    it('has the printed characteristics (type/subtype/color) and deals 2 combat damage unblocked', () => {
        let s: MState = makeState({
            activePlayerId: 'player_1', phaseId: 'combat_attackers',
            battlefield: { player_1: [readyCreature('rg', 'rogue_token')], player_2: [] },
        });
        const perm = s.fields.battlefield.player_1![0]!;
        expect(currentTypes(s, perm)).toEqual(['creature']);
        expect(currentSubtypes(s, perm)).toEqual(['Rogue']);
        expect(instanceColors(perm)).toEqual(['B']);

        const d = declareAttackers(s, 'player_1', ['rg']);
        expect(d.error).toBeUndefined();
        s = d.state;
        s = drainStack(s);
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        const bl = declareBlockers(s, 'player_2', []);
        expect(bl.error).toBeUndefined();
        s = bl.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.counters.health.player_2).toBe(18); // 20 - 2/2's power
    });
});
