// Per-card oracle test for Stoneforge Mystic.
// Oracle: "When this creature enters, you may search your library for an
// Equipment card, reveal it, put it into your hand, then shuffle. {1}{W}, {T}:
// You may put an Equipment card from your hand onto the battlefield."
import { MState, mtgCard, readyCreature, makeState, act, drainStack } from '../../tests/harness.js';

// The seek ETB is registered only through a REAL entry (hand-built boards skip
// registerPrintedAbilities), so cast the Mystic and let it resolve in.
const castMystic = (s: MState): MState => {
    let t = act(s, 'CAST_SPELL', 'player_1', { cardId: 'sfm' }).state;
    t = act(t, 'EXCHANGE_PRIORITY', 'player_1').state;
    t = act(t, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves onto the battlefield
    return drainStack(t); // the seek ETB trigger resolves off the stack → posts the search choice
};

describe('Stoneforge Mystic — search ETB and the deploy ability', () => {
    it('ETB seek fetches an Equipment to hand, then shuffles the library', () => {
        let s = makeState({
            floating: { player_1: 'WWW', player_2: '' },
            hand: { player_1: [mtgCard('sfm', 'stoneforge_mystic')], player_2: [] },
            deck: { player_1: [mtgCard('lens', 'glimmer_lens'), mtgCard('d1', 'island'), mtgCard('d2', 'island')], player_2: [] },
        });
        s = castMystic(s);
        const choice = s.fields.pending_choices[0];
        expect(choice?.entityId).toBe('stoneforge_mystic_search');

        const res = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: 'lens' } });
        expect(res.error).toBeUndefined();
        s = res.state;
        expect(s.fields.hand.player_1!.some(c => c.id === 'lens')).toBe(true);
        expect(s.fields.deck.player_1!.some(c => c.id === 'lens')).toBe(false);
        expect(s.fields.deck.player_1).toHaveLength(2); // the two Islands remain, shuffled
    });

    it('the search is a "may" — declining (cardId: null) is legal and finds nothing', () => {
        let s = makeState({
            floating: { player_1: 'WWW', player_2: '' },
            hand: { player_1: [mtgCard('sfm', 'stoneforge_mystic')], player_2: [] },
            deck: { player_1: [mtgCard('lens', 'glimmer_lens'), mtgCard('d1', 'island')], player_2: [] },
        });
        s = castMystic(s);
        expect(s.fields.pending_choices[0]?.entityId).toBe('stoneforge_mystic_search');
        const res = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: null } });
        expect(res.error).toBeUndefined();
        s = res.state;
        expect(s.fields.hand.player_1!.some(c => c.id === 'lens')).toBe(false); // still in library
        expect(s.fields.deck.player_1).toHaveLength(2);
        expect(s.fields.pending_choices).toHaveLength(0);
    });

    it('a non-Equipment library card cannot be chosen for the search', () => {
        let s = makeState({
            floating: { player_1: 'WWW', player_2: '' },
            hand: { player_1: [mtgCard('sfm', 'stoneforge_mystic')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island')], player_2: [] },
        });
        s = castMystic(s);
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: 'd1' } }).error).toMatch(/does not match/i);
        // Totality: the restricted search still resolves via the decline arm.
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: null } }).error).toBeUndefined();
    });

    it('empty-library ETB still resolves cleanly (fail to find)', () => {
        let s = makeState({
            floating: { player_1: 'WWW', player_2: '' },
            hand: { player_1: [mtgCard('sfm', 'stoneforge_mystic')], player_2: [] },
            deck: { player_1: [], player_2: [] },
        });
        s = castMystic(s);
        expect(s.fields.pending_choices[0]?.entityId).toBe('stoneforge_mystic_search');
        const res = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: null } });
        expect(res.error).toBeUndefined();
        expect(res.state.fields.pending_choices).toHaveLength(0);
    });

    it('{1}{W},{T} deploy puts an Equipment from hand onto the battlefield', () => {
        // deploy is an ACTIVATED ability (resolved from the card def), so a
        // hand-built ready Mystic is legal here.
        let s = makeState({
            floating: { player_1: 'WWW', player_2: '' },
            hand: { player_1: [mtgCard('lens', 'glimmer_lens')], player_2: [] },
            battlefield: { player_1: [readyCreature('sfm', 'stoneforge_mystic')], player_2: [] },
        });
        const act1 = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'sfm', abilityKey: 'deploy' });
        expect(act1.error).toBeUndefined();
        s = act1.state;
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'sfm')!.counters!.tapped).toBe(true); // {T} paid
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // ability resolves → drop choice
        const choice = s.fields.pending_choices[0];
        expect(choice?.entityId).toBe('stoneforge_mystic_drop');

        const res = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'lens' } });
        expect(res.error).toBeUndefined();
        s = drainStack(res.state); // glimmer's own ETB (Rebel token) settles
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'lens')).toBe(true);
        expect(s.fields.hand.player_1!.some(c => c.id === 'lens')).toBe(false);
    });

    it('deploy is a "may" — declining leaves the Equipment in hand', () => {
        let s = makeState({
            floating: { player_1: 'WWW', player_2: '' },
            hand: { player_1: [mtgCard('lens', 'glimmer_lens')], player_2: [] },
            battlefield: { player_1: [readyCreature('sfm', 'stoneforge_mystic')], player_2: [] },
        });
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'sfm', abilityKey: 'deploy' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.pending_choices[0]?.entityId).toBe('stoneforge_mystic_drop');
        const res = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: null } });
        expect(res.error).toBeUndefined();
        s = res.state;
        expect(s.fields.hand.player_1!.some(c => c.id === 'lens')).toBe(true);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'lens')).toBe(false);
    });

    it('deploy with no Equipment in hand resolves to nothing (no dangling choice)', () => {
        let s = makeState({
            floating: { player_1: 'WWW', player_2: '' },
            hand: { player_1: [mtgCard('bolt', 'lightning_bolt')], player_2: [] },
            battlefield: { player_1: [readyCreature('sfm', 'stoneforge_mystic')], player_2: [] },
        });
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'sfm', abilityKey: 'deploy' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.pending_choices).toHaveLength(0);
    });
});
