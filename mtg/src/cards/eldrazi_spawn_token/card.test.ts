// Per-card oracle test, co-located with the card def.
import { makeState, mtgCard, act, currentSubtypes, calculatePower, calculateToughness } from '../../tests/harness.js';

describe('Eldrazi Spawn token — Sacrifice: Add {C}', () => {
    it('sacrifices for {C} without tapping (no {T} symbol printed)', () => {
        const s = makeState({
            battlefield: { player_1: [{ ...mtgCard('spawn', 'eldrazi_spawn_token'), counters: { tapped: false, summoningSickness: true, damage: 0 } }], player_2: [] },
        });
        const res = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'spawn' });
        expect(res.error).toBeUndefined();
        expect(res.state.counters.floating_mana.player_1).toBe('C');
        // The token is sacrificed as the cost, not merely tapped.
        expect(res.state.fields.battlefield.player_1 ?? []).toHaveLength(0);
    });

    it('is a 0/1 Eldrazi Spawn', () => {
        const s = makeState({
            battlefield: { player_1: [{ ...mtgCard('spawn', 'eldrazi_spawn_token'), counters: { tapped: false, summoningSickness: false, damage: 0 } }], player_2: [] },
        });
        const spawn = s.fields.battlefield.player_1!.find(c => c.id === 'spawn')!;
        expect(currentSubtypes(s, spawn as Parameters<typeof currentSubtypes>[1])).toEqual(['Eldrazi', 'Spawn']);
        expect(calculatePower(s, spawn as Parameters<typeof calculatePower>[1])).toBe(0);
        expect(calculateToughness(s, spawn as Parameters<typeof calculateToughness>[1])).toBe(1);
    });
});
