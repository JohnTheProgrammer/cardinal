import { makeState, mtgCard, act, MtgCardInstance } from '../../tests/harness.js';

describe('Indatha Triome — Plains Swamp Forest, enters tapped, taps for W/B/G, cycling {3}', () => {
    it('enters tapped when played, and taps for W, B, or G', () => {
        let s = makeState({ hand: { player_1: [mtgCard('tri', 'indatha_triome')], player_2: [] } });
        s = act(s, 'PLAY_LAND', 'player_1', { cardId: 'tri' }).state;
        const perm = s.fields.battlefield.player_1!.find(c => c.id === 'tri')!;
        expect(perm.counters?.tapped).toBe(true);
        // Untap it manually (lands aren't creatures, so summoning sickness never
        // gates their mana abilities) to exercise all three color options.
        s = { ...s, fields: { ...s.fields, battlefield: { ...s.fields.battlefield,
            player_1: s.fields.battlefield.player_1!.map(c => c.id === 'tri' ? { ...c, counters: { ...c.counters, tapped: false } } : c) } } };
        for (const [key, color] of [['w', 'W'], ['b', 'B'], ['g', 'G']] as const) {
            const res = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'tri', abilityKey: key });
            expect(res.error).toBeUndefined();
            expect(res.state.counters.floating_mana.player_1).toBe(color);
        }
    });

    it('cycles for {3}: discards itself and draws a card', () => {
        let s = makeState({
            floating: { player_1: 'CCC', player_2: '' },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
            hand: { player_1: [mtgCard('tri', 'indatha_triome')], player_2: [] },
        });
        s = act(s, 'CYCLE_CARD', 'player_1', { cardId: 'tri' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.hand.player_1!.map((c: MtgCardInstance) => c.id)).toEqual(['d1']);
        expect(s.fields.graveyard.player_1!.map((c: MtgCardInstance) => c.id)).toEqual(['tri']);
    });
});
