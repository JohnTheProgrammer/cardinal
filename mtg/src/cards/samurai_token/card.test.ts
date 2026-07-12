// Per-card oracle test. Samurai is a plain token minted by The Wandering
// Emperor's -1 ability as "a 2/2 white Samurai creature token with vigilance"
// — the minting card is the source of truth since the token's own oracle.json
// carries only "Vigilance" and no stats.
import { MState, makeState, readyCreature, act, drainStack, declareAttackers, declareBlockers, currentTypes, currentSubtypes, instanceColors, hasKeyword } from '../../tests/harness.js';

describe('Samurai token — a 2/2 white Samurai with vigilance', () => {
    it('has the printed characteristics and does not tap when it attacks (vigilance)', () => {
        let s: MState = makeState({
            activePlayerId: 'player_1', phaseId: 'combat_attackers',
            battlefield: { player_1: [readyCreature('sam', 'samurai_token')], player_2: [] },
        });
        const perm = s.fields.battlefield.player_1![0]!;
        expect(currentTypes(s, perm)).toEqual(['creature']);
        expect(currentSubtypes(s, perm)).toEqual(['Samurai']);
        expect(instanceColors(perm)).toEqual(['W']);
        expect(hasKeyword(s, perm, 'vigilance')).toBe(true);

        const d = declareAttackers(s, 'player_1', ['sam']);
        expect(d.error).toBeUndefined();
        s = d.state;
        s = drainStack(s);
        // Vigilance: attacking must NOT tap it.
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'sam')!.counters!.tapped).toBe(false);

        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        const bl = declareBlockers(s, 'player_2', []);
        expect(bl.error).toBeUndefined();
        s = bl.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.counters.health.player_2).toBe(18);
    });
});
