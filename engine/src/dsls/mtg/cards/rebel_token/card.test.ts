// Per-card oracle test, co-located with the card def. Rebel is a vanilla
// 2/2 red Rebel token — no printed rules text of its own (oracle.json is
// deliberately empty for tokens: source: 'token'). Cross-checked against both
// its minting cards: Glimmer Lens ("create a 2/2 red Rebel creature token")
// and Otharri, Suns' Glory ("create a 2/2 red Rebel creature token") —
// src/dsls/mtg/cards/glimmer_lens/card.ts and .../otharri_suns_glory/card.ts.
import {
    MState, makeState, readyCreature, act, declareAttackers, declareBlockers,
    calculatePower, calculateToughness, currentTypes, currentSubtypes, instanceColors,
} from '../../tests/harness.js';

describe('Rebel token', () => {
    it('is a 2/2 red Rebel creature with no abilities', () => {
        const s = makeState({ battlefield: { player_1: [readyCreature('reb', 'rebel_token')], player_2: [] } });
        const reb = s.fields.battlefield.player_1!.find(c => c.id === 'reb')!;
        expect(calculatePower(s, reb)).toBe(2);
        expect(calculateToughness(s, reb)).toBe(2);
        expect(currentTypes(s, reb)).toContain('creature');
        expect(currentSubtypes(s, reb)).toEqual(['Rebel']);
        expect(instanceColors(reb)).toEqual(['R']);
    });

    it('attacks unblocked for exactly 2 (real combat, not a stat readout)', () => {
        let s = makeState({ phaseId: 'combat_start', battlefield: { player_1: [readyCreature('reb', 'rebel_token')], player_2: [] } });
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // → combat_attackers
        const dec = declareAttackers(s, 'player_1', ['reb']);
        expect(dec.error).toBeUndefined();
        s = dec.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // → declare_blockers pending
        const blk = declareBlockers(s, 'player_2', []);
        expect(blk.error).toBeUndefined();
        s = blk.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // → combat_damage
        expect(s.counters.health.player_2).toBe(18);
    });
});
