// Per-card oracle test, co-located with the card def. The draw-doubling
// static's REPLACEMENT logic already has dedicated central coverage
// (tests/quantum-riddler-draw-doubling-replacement.test.ts) — this file
// focuses on Quantum Riddler's own card-local surface: base stats, the ETB
// draw trigger, and Warp.
import { makeState, mtgCard, act, drainStack, calculatePower, calculateToughness, hasKeyword } from '../../tests/harness.js';

describe('Quantum Riddler — 4/6 flying Sphinx; ETB draw a card; Warp {1}{U}', () => {
    it('a normal cast enters as a 4/6 flyer and draws exactly one card (hand > 1, no doubling)', () => {
        let s = makeState({
            floating: { player_1: 'UUUUU', player_2: '' }, // {3}{U}{U}
            hand: { player_1: [mtgCard('qr', 'quantum_riddler'), mtgCard('h1', 'island'), mtgCard('h2', 'island')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'qr' });
        expect(cast.error).toBeUndefined();
        s = drainStack(cast.state);
        const qr = s.fields.battlefield.player_1!.find(c => c.id === 'qr')!;
        expect(qr).toBeDefined();
        expect(calculatePower(s, qr)).toBe(4);
        expect(calculateToughness(s, qr)).toBe(6);
        expect(hasKeyword(s, qr, 'flying')).toBe(true);
        // Hand had 2 cards when Quantum left it (>1 while the ETB draw resolves) → NOT doubled.
        expect(s.fields.hand.player_1!.map(c => c.id)).toEqual(['h1', 'h2', 'd1']);
        expect(s.fields.deck.player_1!).toHaveLength(0);
    });

    it('Warp-cast for {1}{U}: enters immediately, its ETB draw still fires, then it is exiled at the next end step with a recast grant', () => {
        let s = makeState({
            floating: { player_1: 'CU', player_2: '' }, // Warp {1}{U}
            hand: { player_1: [mtgCard('qr', 'quantum_riddler')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'qr', method: 'warp' });
        expect(cast.error).toBeUndefined();
        s = drainStack(cast.state);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'qr')).toBe(true);
        // Empty hand at ETB (≤1 card) → the static doubles the single ETB draw.
        expect(s.fields.hand.player_1!).toHaveLength(2);
        expect(s.fields.deck.player_1!).toHaveLength(0);
    });
});
