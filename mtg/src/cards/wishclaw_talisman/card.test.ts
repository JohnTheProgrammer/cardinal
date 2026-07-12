// Per-card oracle test for Wishclaw Talisman — "Enters with three wish
// counters. {1}, {T}, Remove a wish counter: Search your library for a card,
// put it into your hand, then shuffle. An opponent gains control of this
// artifact. Activate only during your turn."
import { mtgCard, makeState, act, findEntity } from '../../tests/harness.js';

describe('Wishclaw Talisman — tutor to hand, then hand it to an opponent', () => {
    it('tutors a card, spends a wish counter, and gives control to the opponent', () => {
        let s = makeState({
            floating: { player_1: 'C', player_2: '' },
            deck: { player_1: [mtgCard('tut', 'lightning_bolt'), mtgCard('x', 'island')], player_2: [] },
            battlefield: { player_1: [{ ...mtgCard('wct', 'wishclaw_talisman'), counters: { wish: 3, tapped: false } }], player_2: [] },
        });
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'wct', abilityKey: 'wish' });
        expect(res.error).toBeUndefined();
        s = res.state;
        // A wish counter was removed as a cost (3 → 2).
        expect((findEntity(s, 'wct')!.entity as { counters?: Record<string, unknown> }).counters?.wish).toBe(2);

        // Resolve the ability off the stack → posts the search choice + hands control over.
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        const choice = s.fields.pending_choices[0]!;
        expect(choice.counters!.chooser).toBe('player_1');
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: 'tut' } }).state;

        // Tutored to the activator's hand…
        expect(s.fields.hand.player_1!.some(c => c.id === 'tut')).toBe(true);
        expect(s.fields.deck.player_1!.some(c => c.id === 'tut')).toBe(false);
        // …and the Talisman itself now belongs to the opponent.
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'wct')).toBe(true);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'wct')).toBe(false);
    });

    it("can't be activated during an opponent's turn", () => {
        // player_1 holds priority, but it is player_2's turn.
        const s = makeState({
            activePlayerId: 'player_2', priority: 'player_1',
            floating: { player_1: 'C', player_2: '' },
            deck: { player_1: [mtgCard('tut', 'lightning_bolt')], player_2: [] },
            battlefield: { player_1: [{ ...mtgCard('wct', 'wishclaw_talisman'), counters: { wish: 3, tapped: false } }], player_2: [] },
        });
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'wct', abilityKey: 'wish' }).error).toMatch(/your turn/i);
    });
});
