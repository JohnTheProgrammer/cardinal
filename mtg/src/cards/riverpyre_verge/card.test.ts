// Per-card oracle test, co-located with the card def. Riverpyre Verge is a
// `vergeLand(..., main: 'R', cond: 'U', condSubtypes: ['Island','Mountain'])`
// instantiation — no basic types of its own (not fetchable). {T}: Add R
// always; {T}: Add U only while controlling an Island or a Mountain.
import { MState, makeState, mtgCard, act } from '../../tests/harness.js';
import { MtgCardInstance } from '../../types.js';

describe('Riverpyre Verge', () => {
    const artifact = (id: string, entityId: string, counters: Record<string, unknown> = {}) =>
        ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;

    it('always taps for R', () => {
        const s = makeState({ battlefield: { player_1: [artifact('rp', 'riverpyre_verge')], player_2: [] } });
        const res = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'rp', abilityKey: 'r' });
        expect(res.error).toBeUndefined();
        expect(res.state.counters.floating_mana.player_1).toBe('R');
    });

    it("U is illegal without an Island or Mountain, and legal with one", () => {
        const noBasic = makeState({ battlefield: { player_1: [artifact('rp', 'riverpyre_verge')], player_2: [] } });
        expect(act(noBasic, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'rp', abilityKey: 'u' }).error).toContain('activate only if');

        const withIsland = makeState({ battlefield: { player_1: [artifact('rp', 'riverpyre_verge'), artifact('isl', 'island')], player_2: [] } });
        const r1 = act(withIsland, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'rp', abilityKey: 'u' });
        expect(r1.error).toBeUndefined();
        expect(r1.state.counters.floating_mana.player_1).toBe('U');

        const withMountain = makeState({ battlefield: { player_1: [artifact('rp', 'riverpyre_verge'), artifact('mtn', 'mountain')], player_2: [] } });
        const r2 = act(withMountain, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'rp', abilityKey: 'u' });
        expect(r2.error).toBeUndefined();
        expect(r2.state.counters.floating_mana.player_1).toBe('U');
    });
});
