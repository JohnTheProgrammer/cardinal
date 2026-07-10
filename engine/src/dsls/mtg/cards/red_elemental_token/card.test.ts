// Per-card oracle test, co-located with the card def. Elemental is a vanilla
// 1/1 red Elemental token — no printed rules text of its own (oracle.json is
// deliberately empty for tokens: source: 'token'). Cross-checked against its
// minting card, Seasoned Pyromancer ("create a 1/1 red Elemental creature
// token" x2 on both its ETB loot and its graveyard ability) —
// src/dsls/mtg/cards/seasoned_pyromancer/card.ts.
import {
    MState, makeState, readyCreature, act, declareAttackers, declareBlockers,
    calculatePower, calculateToughness, currentTypes, currentSubtypes, instanceColors,
} from '../../tests/harness.js';

describe('Elemental token (red)', () => {
    it('is a 1/1 red Elemental creature with no abilities', () => {
        const s = makeState({ battlefield: { player_1: [readyCreature('el', 'red_elemental_token')], player_2: [] } });
        const el = s.fields.battlefield.player_1!.find(c => c.id === 'el')!;
        expect(calculatePower(s, el)).toBe(1);
        expect(calculateToughness(s, el)).toBe(1);
        expect(currentTypes(s, el)).toContain('creature');
        expect(currentSubtypes(s, el)).toEqual(['Elemental']);
        expect(instanceColors(el)).toEqual(['R']);
    });

    it('attacks unblocked for exactly 1 (real combat, not a stat readout)', () => {
        let s = makeState({ phaseId: 'combat_start', battlefield: { player_1: [readyCreature('el', 'red_elemental_token')], player_2: [] } });
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // → combat_attackers
        const dec = declareAttackers(s, 'player_1', ['el']);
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
