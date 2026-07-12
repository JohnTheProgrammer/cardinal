// Per-card oracle test, co-located with the card def. Raugrin Triome is a
// `triome(...)` instantiation (URW) — Island Mountain Plains subtypes, enters
// tapped, {T}: Add U/R/W, Cycling {3}.
import { MState, makeState, mtgCard, act, drainStack } from '../../tests/harness.js';
import { MtgCardInstance } from '../../types.js';

describe('Raugrin Triome', () => {
    const artifact = (id: string, entityId: string, counters: Record<string, unknown> = {}) =>
        ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;

    it('enters tapped', () => {
        let s = makeState({ hand: { player_1: [mtgCard('rg', 'raugrin_triome')], player_2: [] } });
        const res = act(s, 'PLAY_LAND', 'player_1', { cardId: 'rg' });
        expect(res.error).toBeUndefined();
        s = res.state;
        const land = s.fields.battlefield.player_1!.find(c => c.id === 'rg')!;
        expect(land.counters?.tapped).toBe(true);
    });

    it('taps for U, R, or W (and nothing else)', () => {
        for (const [key, color] of [['u', 'U'], ['r', 'R'], ['w', 'W']] as const) {
            const s = makeState({ battlefield: { player_1: [artifact('rg', 'raugrin_triome')], player_2: [] } });
            const res = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'rg', abilityKey: key });
            expect(res.error).toBeUndefined();
            expect(res.state.counters.floating_mana.player_1).toBe(color);
        }
        const s = makeState({ battlefield: { player_1: [artifact('rg', 'raugrin_triome')], player_2: [] } });
        expect(act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'rg', abilityKey: 'b' }).error).toBeDefined();
    });

    it('cycles for {3}: discard it, draw a card', () => {
        let s = makeState({
            floating: { player_1: 'CCC', player_2: '' },
            deck: { player_1: [mtgCard('d1', 'mountain')], player_2: [] },
            hand: { player_1: [mtgCard('rg', 'raugrin_triome')], player_2: [] },
        });
        const res = act(s, 'CYCLE_CARD', 'player_1', { cardId: 'rg' });
        expect(res.error).toBeUndefined();
        s = res.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = drainStack(s);
        expect(s.fields.graveyard.player_1!.map(c => c.id)).toEqual(['rg']);
        expect(s.fields.hand.player_1!.map(c => c.id)).toEqual(['d1']);
    });
});
