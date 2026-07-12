// Per-card oracle test, co-located with the card def.
// Oracle: Artifact — Treasure. "{T}, Sacrifice this token: Add one mana of any color."
import { makeState, mtgCard, act, MtgCardInstance } from '../../tests/harness.js';

describe('Treasure token — {T}, Sacrifice: add one mana of any color', () => {
    it('tapping and sacrificing produces exactly one mana of the chosen color, and the token is gone', () => {
        let s = makeState({
            battlefield: { player_1: [{ ...mtgCard('t1', 'treasure_token'), counters: { tapped: false } } as MtgCardInstance], player_2: [] },
        });
        const res = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 't1', abilityKey: 'g' });
        expect(res.error).toBeUndefined();
        s = res.state;
        expect(s.counters.floating_mana.player_1).toBe('G'); // exactly one mana unit
        expect(s.fields.battlefield.player_1!.some(c => c.id === 't1')).toBe(false); // sacrificed
    });

    it('each color key produces its own color and the token cannot be reused', () => {
        let s = makeState({
            battlefield: { player_1: [{ ...mtgCard('t2', 'treasure_token'), counters: { tapped: false } } as MtgCardInstance], player_2: [] },
        });
        s = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 't2', abilityKey: 'b' }).state;
        expect(s.counters.floating_mana.player_1).toBe('B');
        // Second activation on the (now-gone) token is illegal.
        const again = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 't2', abilityKey: 'u' });
        expect(again.error).toBeDefined();
    });

    it('two treasures activated in one batch each yield exactly one mana (no cross-contamination)', () => {
        let s = makeState({
            battlefield: { player_1: [
                { ...mtgCard('t3', 'treasure_token'), counters: { tapped: false } } as MtgCardInstance,
                { ...mtgCard('t4', 'treasure_token'), counters: { tapped: false } } as MtgCardInstance,
            ], player_2: [] },
        });
        s = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 't3', abilityKey: 'r' }).state;
        s = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 't4', abilityKey: 'w' }).state;
        expect(s.counters.floating_mana.player_1).toBe('RW');
        expect(s.fields.battlefield.player_1!.length).toBe(0); // both sacrificed, one token each
    });
});
