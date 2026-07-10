// Per-card oracle test, co-located with the card def.
// Oracle: "Exile Time Spiral. Each player shuffles their hand and graveyard
// into their library, then draws seven cards. You untap up to six lands."
import { MState, mtgCard, makeState, act, MtgCardInstance } from '../../tests/harness.js';

const land = (id: string, tapped: boolean, entityId = 'island') =>
    ({ ...mtgCard(id, entityId), counters: { tapped } }) as MtgCardInstance;
const deckOf = (prefix: string, n: number) =>
    Array.from({ length: n }, (_, i) => mtgCard(`${prefix}${i}`, i % 2 ? 'mountain' : 'island'));

const castAndResolve = (s: MState): MState => {
    const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'ts' });
    expect(cast.error).toBeUndefined();
    let t = act(cast.state, 'EXCHANGE_PRIORITY', 'player_1');
    expect(t.error).toBeUndefined();
    t = act(t.state, 'EXCHANGE_PRIORITY', 'player_2'); // sorcery resolves
    expect(t.error).toBeUndefined();
    return t.state;
};

describe('Time Spiral — wheel-seven + self-exile + untap', () => {
    it('each player shuffles hand+graveyard into library and draws seven; TS exiles itself', () => {
        let s = makeState({
            floating: { player_1: 'UUCCCC', player_2: '' },
            hand: { player_1: [mtgCard('ts', 'time_spiral'), mtgCard('h1', 'island'), mtgCard('h2', 'mountain')],
                    player_2: [mtgCard('q1', 'island'), mtgCard('q2', 'mountain'), mtgCard('q3', 'island')] },
            graveyard: { player_1: [mtgCard('g1', 'lightning_bolt')], player_2: [mtgCard('g2', 'opt'), mtgCard('g3', 'opt')] },
            deck: { player_1: deckOf('a', 10), player_2: deckOf('b', 10) },
        });
        s = castAndResolve(s);
        expect(s.fields.hand.player_1).toHaveLength(7);
        expect(s.fields.hand.player_2).toHaveLength(7);
        expect(s.fields.graveyard.player_1).toHaveLength(0); // shuffled away
        expect(s.fields.graveyard.player_2).toHaveLength(0);
        expect(s.fields.exile.player_1!.some(c => c.id === 'ts')).toBe(true); // self-exiled, not graveyard
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'ts')).toBe(false);
    });

    it('BATCHED per-player: each library ends with exactly its own cards, no cross-contamination', () => {
        let s = makeState({
            floating: { player_1: 'UUCCCC', player_2: '' },
            hand: { player_1: [mtgCard('ts', 'time_spiral')], player_2: [] },
            graveyard: { player_1: [], player_2: [] },
            deck: { player_1: deckOf('a', 9), player_2: deckOf('b', 9) },
        });
        s = castAndResolve(s);
        // Each player draws 7 from their own 9-card library → 2 left each; both
        // draws computed off one snapshot but applied serially (§4.1a).
        expect(s.fields.hand.player_1).toHaveLength(7);
        expect(s.fields.hand.player_2).toHaveLength(7);
        expect(s.fields.deck.player_1).toHaveLength(2);
        expect(s.fields.deck.player_2).toHaveLength(2);
        expect([...s.fields.hand.player_1!, ...s.fields.deck.player_1!].every(c => c.id.startsWith('a'))).toBe(true);
        expect([...s.fields.hand.player_2!, ...s.fields.deck.player_2!].every(c => c.id.startsWith('b'))).toBe(true);
    });

    it('untaps up to six lands you control (choice), leaving unpicked lands tapped', () => {
        let s = makeState({
            floating: { player_1: 'UUCCCC', player_2: '' },
            hand: { player_1: [mtgCard('ts', 'time_spiral')], player_2: [] },
            deck: { player_1: deckOf('a', 8), player_2: deckOf('b', 8) },
            battlefield: { player_1: [land('L1', true), land('L2', true), land('L3', true)], player_2: [] },
        });
        s = castAndResolve(s);
        const pc = s.fields.pending_choices.find(c => c.entityId === 'time_spiral_unwind')!;
        expect(pc).toBeDefined();
        const untap = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { lands: ['L1', 'L2'] } });
        expect(untap.error).toBeUndefined();
        s = untap.state;
        const bf = s.fields.battlefield.player_1!;
        expect(bf.find(c => c.id === 'L1')!.counters!.tapped).toBe(false);
        expect(bf.find(c => c.id === 'L2')!.counters!.tapped).toBe(false);
        expect(bf.find(c => c.id === 'L3')!.counters!.tapped).toBe(true); // not chosen
    });

    it('untap validation: more than six lands or a non-land are rejected; decline is legal', () => {
        let s = makeState({
            floating: { player_1: 'UUCCCC', player_2: '' },
            hand: { player_1: [mtgCard('ts', 'time_spiral')], player_2: [] },
            deck: { player_1: deckOf('a', 8), player_2: deckOf('b', 8) },
            battlefield: { player_1: [...Array.from({ length: 7 }, (_, i) => land(`L${i}`, true))], player_2: [] },
        });
        s = castAndResolve(s);
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { lands: ['L0', 'L1', 'L2', 'L3', 'L4', 'L5', 'L6'] } }).error)
            .toMatch(/up to six/i);
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { lands: ['ts'] } }).error).toMatch(/not a land/i);
        const dec = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { lands: null } });
        expect(dec.error).toBeUndefined();
        s = dec.state;
        expect(s.fields.battlefield.player_1!.every(c => c.counters!.tapped)).toBe(true); // all still tapped
    });

    it('no tapped land you control → no untap choice posted (totality)', () => {
        let s = makeState({
            floating: { player_1: 'UUCCCC', player_2: '' },
            hand: { player_1: [mtgCard('ts', 'time_spiral')], player_2: [] },
            deck: { player_1: deckOf('a', 8), player_2: deckOf('b', 8) },
            battlefield: { player_1: [land('L1', false)], player_2: [] }, // untapped already
        });
        s = castAndResolve(s);
        expect(s.fields.pending_choices).toHaveLength(0);
    });
});
