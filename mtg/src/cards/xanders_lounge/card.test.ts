// Per-card oracle test for Xander's Lounge — Island Swamp Mountain triome:
// enters tapped, taps for U/B/R, Cycling {3}.
import { makeState, mtgCard, act, MtgCardInstance } from '../../tests/harness.js';

describe("Xander's Lounge — Island Swamp Mountain triome, enters tapped, U/B/R, cycling {3}", () => {
    it('enters tapped, and taps for U, B, or R', () => {
        let s = makeState({ hand: { player_1: [mtgCard('tri', 'xanders_lounge')], player_2: [] } });
        s = act(s, 'PLAY_LAND', 'player_1', { cardId: 'tri' }).state;
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'tri')!.counters?.tapped).toBe(true);
        s = { ...s, fields: { ...s.fields, battlefield: { ...s.fields.battlefield,
            player_1: s.fields.battlefield.player_1!.map(c => c.id === 'tri' ? { ...c, counters: { ...c.counters, tapped: false } } : c) } } };
        for (const [key, color] of [['u', 'U'], ['b', 'B'], ['r', 'R']] as const) {
            const res = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'tri', abilityKey: key });
            expect(res.error).toBeUndefined();
            expect(res.state.counters.floating_mana.player_1).toBe(color);
        }
    });

    it('cycles for {3}: discards itself and draws a card', () => {
        let s = makeState({
            floating: { player_1: 'CCC', player_2: '' },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
            hand: { player_1: [mtgCard('tri', 'xanders_lounge')], player_2: [] },
        });
        s = act(s, 'CYCLE_CARD', 'player_1', { cardId: 'tri' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.hand.player_1!.map((c: MtgCardInstance) => c.id)).toEqual(['d1']);
        expect(s.fields.graveyard.player_1!.map((c: MtgCardInstance) => c.id)).toEqual(['tri']);
    });
});
