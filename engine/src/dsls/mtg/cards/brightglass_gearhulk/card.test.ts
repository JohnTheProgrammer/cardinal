// Per-card oracle test for Brightglass Gearhulk.
// Oracle: "First strike, trample. When this creature enters, you may search your
//          library for up to two artifact, creature, and/or enchantment cards
//          with mana value 1 or less, reveal them, put them into your hand, then
//          shuffle."
import { MState, mtgCard, makeState, act, drainStack, hasKeyword, MtgCardInstance } from '../../tests/harness.js';

const FETCH = 'brightglass_gearhulk_fetch';

// Cast the Gearhulk and let its ETB trigger resolve up to the pending search.
const castToSearch = (s: MState, cardId = 'bg', caster = 'player_1'): MState => {
    const cast = act(s, 'CAST_SPELL', caster, { cardId });
    expect(cast.error).toBeUndefined();
    s = cast.state;
    s = act(s, 'EXCHANGE_PRIORITY', caster).state;
    s = act(s, 'EXCHANGE_PRIORITY', caster === 'player_1' ? 'player_2' : 'player_1').state; // enters
    return drainStack(s); // ETB trigger resolves and posts the fetch choice
};

describe('Brightglass Gearhulk', () => {
    const base = (deck: MtgCardInstance[]) => makeState({
        floating: { player_1: 'GGWW' },
        hand: { player_1: [mtgCard('bg', 'brightglass_gearhulk')] },
        deck: { player_1: deck },
    });

    it('has first strike and trample once on the battlefield', () => {
        const s = castToSearch(base([mtgCard('sail', 'spectral_sailor')]));
        const body = s.fields.battlefield.player_1!.find(c => c.id === 'bg')!;
        expect(hasKeyword(s, body, 'first_strike') || hasKeyword(s, body, 'firstStrike')).toBe(true);
        expect(hasKeyword(s, body, 'trample')).toBe(true);
    });

    it('ETB: fetches up to two qualifying cards to hand, then shuffles the library', () => {
        let s = castToSearch(base([
            mtgCard('sail', 'spectral_sailor'), // creature, mv 1 ✓
            mtgCard('mox', 'chrome_mox'),       // artifact, mv 0 ✓
            mtgCard('isl', 'island'),           // land — not a legal pick
        ]));
        expect(s.fields.pending_choices[0]!.entityId).toBe(FETCH);
        const done = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cards: ['sail', 'mox'] } });
        expect(done.error).toBeUndefined();
        s = done.state;
        expect(s.fields.hand.player_1!.map(c => c.id).sort()).toEqual(['mox', 'sail']); // both to hand
        expect(s.fields.deck.player_1!.map(c => c.id)).toEqual(['isl']); // land stayed behind
    });

    it('"you may" — the search can be declined, leaving the library untouched', () => {
        let s = castToSearch(base([mtgCard('sail', 'spectral_sailor'), mtgCard('mox', 'chrome_mox')]));
        const declined = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: {} }); // no `cards` ⇒ decline
        expect(declined.error).toBeUndefined();
        s = declined.state;
        expect(s.fields.hand.player_1!.filter(c => c.id !== 'bg')).toHaveLength(0);
        expect(s.fields.deck.player_1!).toHaveLength(2);
    });

    it('rejects illegal picks: more than two, or a card outside the type/mana-value filter', () => {
        const s = castToSearch(base([
            mtgCard('sail', 'spectral_sailor'), mtgCard('mox', 'chrome_mox'), mtgCard('isl', 'island'),
        ]));
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cards: ['sail', 'mox', 'isl'] } }).error).toBeDefined();
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cards: ['isl'] } }).error).toBeDefined(); // a land
    });

    it('empty library: the ETB trigger posts no choice and the game does not stall', () => {
        const cast = act(makeState({
            floating: { player_1: 'GGWW' },
            hand: { player_1: [mtgCard('bg', 'brightglass_gearhulk')] },
            deck: { player_1: [] },
        }), 'CAST_SPELL', 'player_1', { cardId: 'bg' });
        expect(cast.error).toBeUndefined();
        let s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = drainStack(s);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'bg')).toBe(true);
        expect(s.fields.pending_choices).toHaveLength(0);
    });

    it('BATCHED: two Gearhulks each fire an independent ETB search with distinct choice ids', () => {
        // Two entries (sequential — a single-settle double-ETB needs a mass blink);
        // each ETB mints its own fetch choice, and the two must not collide.
        let s = makeState({
            floating: { player_1: 'GGWWGGWW' },
            hand: { player_1: [mtgCard('bg1', 'brightglass_gearhulk'), mtgCard('bg2', 'brightglass_gearhulk')] },
            deck: { player_1: [mtgCard('q0', 'spectral_sailor'), mtgCard('q1', 'spectral_sailor'),
                               mtgCard('q2', 'chrome_mox'), mtgCard('q3', 'chrome_mox')] },
        });
        s = castToSearch(s, 'bg1');
        const firstChoice = s.fields.pending_choices[0]!;
        expect(firstChoice.entityId).toBe(FETCH);
        const firstId = firstChoice.id;
        let ans = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cards: ['q0'] } });
        expect(ans.error).toBeUndefined();
        s = ans.state;
        expect(s.fields.hand.player_1!.some(c => c.id === 'q0')).toBe(true);

        s = castToSearch(s, 'bg2');
        const secondChoice = s.fields.pending_choices[0]!;
        expect(secondChoice.entityId).toBe(FETCH);
        expect(secondChoice.id).not.toBe(firstId); // no id collision across entries
        ans = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cards: ['q2'] } });
        expect(ans.error).toBeUndefined();
        s = ans.state;
        expect(s.fields.hand.player_1!.filter(c => c.id === 'q0' || c.id === 'q2')).toHaveLength(2);
        expect(s.fields.battlefield.player_1!.filter(c => c.entityId === 'brightglass_gearhulk')).toHaveLength(2);
    });
});
