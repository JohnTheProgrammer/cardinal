// Per-card oracle test, co-located with the card def. Rabbit is a vanilla
// 1/1 white Rabbit token — no printed rules text of its own (oracle.json is
// deliberately empty for tokens: source: 'token'). Cross-checked against its
// minting card, Jacked Rabbit ("create a number of 1/1 white Rabbit creature
// tokens equal to this creature's power") — src/dsls/mtg/cards/jacked_rabbit/card.ts.
import {
    MState, makeState, readyCreature, act, declareAttackers, declareBlockers,
    calculatePower, calculateToughness, currentTypes, currentSubtypes, instanceColors,
} from '../../tests/harness.js';

describe('Rabbit token', () => {
    it('is a 1/1 white Rabbit creature with no abilities', () => {
        const s = makeState({ battlefield: { player_1: [readyCreature('rab', 'rabbit_token')], player_2: [] } });
        const rab = s.fields.battlefield.player_1!.find(c => c.id === 'rab')!;
        expect(calculatePower(s, rab)).toBe(1);
        expect(calculateToughness(s, rab)).toBe(1);
        expect(currentTypes(s, rab)).toContain('creature');
        expect(currentSubtypes(s, rab)).toEqual(['Rabbit']);
        expect(instanceColors(rab)).toEqual(['W']);
    });

    it('attacks unblocked for exactly 1 (real combat, not a stat readout)', () => {
        let s = makeState({ phaseId: 'combat_start', battlefield: { player_1: [readyCreature('rab', 'rabbit_token')], player_2: [] } });
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // → combat_attackers
        const dec = declareAttackers(s, 'player_1', ['rab']);
        expect(dec.error).toBeUndefined();
        s = dec.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // → declare_blockers pending
        const blk = declareBlockers(s, 'player_2', []);
        expect(blk.error).toBeUndefined();
        s = blk.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // → combat_damage
        expect(s.counters.health.player_2).toBe(19);
    });
});
