// Per-card oracle test. "When this creature enters, reveal the top four cards
// of your library. You may put a land card from among them into your hand.
// Put the rest into your graveyard."
import { MState, makeState, mtgCard, act, drainStack } from '../../tests/harness.js';

describe('Satyr Wayfinder — reveal 4, take a land, bin the rest', () => {
    it('puts the chosen land into hand and mills the other three revealed cards', () => {
        let s: MState = makeState({
            floating: { player_1: 'CG' },
            hand: { player_1: [mtgCard('sw', 'satyr_wayfinder')] },
            deck: {
                player_1: [
                    mtgCard('d1', 'shock'), mtgCard('d2', 'island'),
                    mtgCard('d3', 'counterspell'), mtgCard('d4', 'mountain'),
                    mtgCard('d5', 'forest'), // stays in library — beyond the top 4
                ],
            },
        });
        const r = act(s, 'CAST_SPELL', 'player_1', { cardId: 'sw' });
        expect(r.error).toBeUndefined();
        s = r.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // Satyr Wayfinder resolves, ETB fires
        s = drainStack(s); // the ETB trigger resolves off the stack (CR 603.3)

        const pc = s.fields.pending_choices[0];
        expect(pc?.entityId).toBe('dig_bin');
        const ids = ((pc!.counters!.ids as string) || '').split(',');
        expect(ids).toEqual(['d1', 'd2', 'd3', 'd4']); // exactly the top 4, in order

        const take = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'd2' } }); // the Island
        expect(take.error).toBeUndefined();
        s = take.state;
        expect(s.fields.hand.player_1!.some(c => c.id === 'd2')).toBe(true);
        expect(s.fields.graveyard.player_1!.map(c => c.id).sort()).toEqual(['d1', 'd3', 'd4']);
        expect(s.fields.deck.player_1!.some(c => c.id === 'd5')).toBe(true); // untouched, still in library
    });

    it('refuses to take a nonland card from the reveal', () => {
        let s: MState = makeState({
            floating: { player_1: 'CG' },
            hand: { player_1: [mtgCard('sw', 'satyr_wayfinder')] },
            deck: { player_1: [mtgCard('d1', 'shock'), mtgCard('d2', 'counterspell')] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'sw' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = drainStack(s);
        const bad = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'd1' } }); // Shock is not a land
        expect(bad.error).toMatch(/does not match/i);
    });
});
