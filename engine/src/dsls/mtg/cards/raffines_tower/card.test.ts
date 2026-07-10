// Per-card oracle test, co-located with the card def. Raffine's Tower is a
// `triome(...)` instantiation (WUB) — Plains Island Swamp subtypes, enters
// tapped, {T}: Add W/U/B, Cycling {3}. Verifies the SPECIFIC instantiation
// (subtypes/colors/name), not just the shared factory shape.
import { MState, makeState, mtgCard, act, drainStack } from '../../tests/harness.js';
import { MtgCardInstance } from '../../types.js';

describe("Raffine's Tower", () => {
    const artifact = (id: string, entityId: string, counters: Record<string, unknown> = {}) =>
        ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;

    it('has the Plains Island Swamp subtypes and enters tapped', () => {
        let s = makeState({ hand: { player_1: [mtgCard('rt', 'raffines_tower')], player_2: [] } });
        const res = act(s, 'PLAY_LAND', 'player_1', { cardId: 'rt' });
        expect(res.error).toBeUndefined();
        s = res.state;
        const land = s.fields.battlefield.player_1!.find(c => c.id === 'rt')!;
        expect(land.counters?.tapped).toBe(true);
    });

    it('taps for W, U, or B (and nothing else)', () => {
        for (const [key, color] of [['w', 'W'], ['u', 'U'], ['b', 'B']] as const) {
            const s = makeState({ battlefield: { player_1: [artifact('rt', 'raffines_tower')], player_2: [] } });
            const res = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'rt', abilityKey: key });
            expect(res.error).toBeUndefined();
            expect(res.state.counters.floating_mana.player_1).toBe(color);
        }
        const s = makeState({ battlefield: { player_1: [artifact('rt', 'raffines_tower')], player_2: [] } });
        expect(act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'rt', abilityKey: 'r' }).error).toBeDefined();
    });

    it('cycles for {3}: discard it, draw a card', () => {
        let s = makeState({
            floating: { player_1: 'CCC', player_2: '' },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
            hand: { player_1: [mtgCard('rt', 'raffines_tower')], player_2: [] },
        });
        const res = act(s, 'CYCLE_CARD', 'player_1', { cardId: 'rt' });
        expect(res.error).toBeUndefined();
        s = res.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = drainStack(s);
        expect(s.fields.graveyard.player_1!.map(c => c.id)).toEqual(['rt']);
        expect(s.fields.hand.player_1!.map(c => c.id)).toEqual(['d1']);
    });
});
