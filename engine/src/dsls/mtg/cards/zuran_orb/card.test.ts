// Per-card oracle test for Zuran Orb — "Sacrifice a land: You gain 2 life." A
// free activated ability whose cost is sacrificing a land; life-gain routes
// through gainLife.
import { mtgCard, makeState, act } from '../../tests/harness.js';

describe('Zuran Orb — sacrifice a land to gain 2 life', () => {
    it('sacrifices the chosen land and gains its controller 2 life', () => {
        let s = makeState({
            battlefield: {
                player_1: [
                    { ...mtgCard('orb', 'zuran_orb'), counters: {} },
                    { ...mtgCard('ld', 'island'), counters: { tapped: false } },
                ],
                player_2: [],
            },
        });
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'orb', abilityKey: 'gain', targets: [], payment: { sacrifice: ['ld'] } });
        expect(res.error).toBeUndefined();
        s = res.state;
        // Land sacrificed as the cost.
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'ld')).toBe(false);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'ld')).toBe(true);
        // Ability resolves → gain 2 life.
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.counters.health.player_1).toBe(22);
    });

    it('requires a land to sacrifice (no land → cannot activate)', () => {
        const s = makeState({
            battlefield: { player_1: [{ ...mtgCard('orb', 'zuran_orb'), counters: {} }], player_2: [] },
        });
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'orb', abilityKey: 'gain', targets: [], payment: { sacrifice: [] } }).error).toBeDefined();
    });
});
