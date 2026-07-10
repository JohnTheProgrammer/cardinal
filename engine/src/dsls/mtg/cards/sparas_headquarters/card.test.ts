// Factory-built via triome('sparas_headquarters', ..., ['Forest','Plains','Island']).
// Reference pattern: ketria_triome/card.test.ts.
import { makeState, mtgCard, act, MtgCardInstance } from '../../tests/harness.js';

describe("Spara's Headquarters — Forest Plains Island, enters tapped, taps for G/W/U, cycling {3}", () => {
    it('enters tapped and taps for its three colors once untapped', () => {
        let s = makeState({ hand: { player_1: [mtgCard('spa', 'sparas_headquarters')], player_2: [] } });
        s = act(s, 'PLAY_LAND', 'player_1', { cardId: 'spa' }).state;
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'spa')!.counters?.tapped).toBe(true);
        s = { ...s, fields: { ...s.fields, battlefield: { ...s.fields.battlefield,
            player_1: s.fields.battlefield.player_1!.map(c => c.id === 'spa' ? { ...c, counters: { ...c.counters, tapped: false } } : c) } } };
        for (const [key, color] of [['g', 'G'], ['w', 'W'], ['u', 'U']] as const) {
            const res = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'spa', abilityKey: key });
            expect(res.error).toBeUndefined();
            expect(res.state.counters.floating_mana.player_1).toBe(color);
        }
    });

    it('cycles for {3}: discards itself and draws a card', () => {
        let s = makeState({
            floating: { player_1: 'CCC', player_2: '' },
            deck: { player_1: [mtgCard('d1', 'forest')], player_2: [] },
            hand: { player_1: [mtgCard('spa', 'sparas_headquarters')], player_2: [] },
        });
        s = act(s, 'CYCLE_CARD', 'player_1', { cardId: 'spa' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.hand.player_1!.map((c: MtgCardInstance) => c.id)).toEqual(['d1']);
        expect(s.fields.graveyard.player_1!.map((c: MtgCardInstance) => c.id)).toEqual(['spa']);
    });
});
