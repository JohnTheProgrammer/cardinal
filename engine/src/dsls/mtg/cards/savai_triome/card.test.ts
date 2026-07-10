// Per-card oracle test. Savai Triome: Mountain Plains Swamp, enters tapped,
// taps for R/W/B, Cycling {3}.
import { MState, makeState, mtgCard, act, currentSubtypes } from '../../tests/harness.js';

describe('Savai Triome — R/W/B triland, enters tapped, Cycling {3}', () => {
    it('enters tapped with all three basic land subtypes and taps for R, W, or B', () => {
        let s: MState = makeState({ hand: { player_1: [mtgCard('tr', 'savai_triome')] } });
        const r = act(s, 'PLAY_LAND', 'player_1', { cardId: 'tr' });
        expect(r.error).toBeUndefined();
        s = r.state;
        const land = s.fields.battlefield.player_1!.find(c => c.id === 'tr')!;
        expect(land.counters?.tapped).toBe(true); // "this land enters tapped"
        expect(currentSubtypes(s, land)).toEqual(['Mountain', 'Plains', 'Swamp']);
    });

    it('can be cycled for {3}: discard it, draw a card', () => {
        let s: MState = makeState({
            floating: { player_1: 'CCC' },
            hand: { player_1: [mtgCard('tr', 'savai_triome')] },
            deck: { player_1: [mtgCard('d1', 'island')] },
        });
        const r = act(s, 'CYCLE_CARD', 'player_1', { cardId: 'tr' });
        expect(r.error).toBeUndefined();
        s = r.state;
        expect(s.fields.hand.player_1!.some(c => c.id === 'tr')).toBe(false);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'tr')).toBe(true);
        expect(s.counters.floating_mana.player_1).toBe('');
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // the draw ability resolves
        expect(s.fields.hand.player_1!.some(c => c.id === 'd1')).toBe(true); // drew the card
    });
});
