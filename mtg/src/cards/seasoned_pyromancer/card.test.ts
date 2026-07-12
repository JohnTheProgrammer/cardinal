// Per-card oracle test for Seasoned Pyromancer.
//   ETB kindle — discard two, then draw two; a 1/1 red Elemental per NONLAND
//                discarded (a choice-poster with an id-array answer).
//   flashfire  — {3}{R}{R}, exile from your graveyard: create two Elementals.
// The Pyromancer enters via a real cast so registerPrintedAbilities wires the
// ETB trigger. Shared driver helpers come from the MTG test harness.
import { MState, makeState, mtgCard, act, drainStack } from '../../tests/harness.js';

describe('Seasoned Pyromancer', () => {
    const elementals = (s: MState, pid = 'player_1') => (s.fields.battlefield[pid] || []).filter(c => c.entityId === 'red_elemental_token');
    // Cast the Pyromancer for real → it enters → kindle choice is posted.
    const castPyromancer = (s: MState): MState => {
        let t = act(s, 'CAST_SPELL', 'player_1', { cardId: 'pyro' }).state;
        t = act(t, 'EXCHANGE_PRIORITY', 'player_1').state;
        t = act(t, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves → ETB kindling → posts kindle
        return drainStack(t);
    };

    it('kindle: discarding one land + one nonland draws two and makes ONE Elemental', () => {
        let s = makeState({
            floating: { player_1: 'CRR', player_2: '' },
            hand: { player_1: [mtgCard('pyro', 'seasoned_pyromancer'), mtgCard('land', 'forest'), mtgCard('spell', 'shock')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island')], player_2: [] },
        });
        s = castPyromancer(s);
        expect(s.fields.pending_choices[0]?.entityId).toBe('seasoned_pyromancer_kindle');
        const ans = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { discard: ['land', 'spell'] } });
        expect(ans.error).toBeUndefined();
        s = drainStack(ans.state);
        expect(elementals(s)).toHaveLength(1); // one nonland (shock) discarded → 1 Elemental
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'land')).toBe(true);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'spell')).toBe(true);
        expect(s.fields.hand.player_1!.filter(c => c.id === 'd1' || c.id === 'd2')).toHaveLength(2); // drew two
    });

    it('kindle: discarding two lands makes NO Elemental (nonland guard)', () => {
        let s = makeState({
            floating: { player_1: 'CRR', player_2: '' },
            hand: { player_1: [mtgCard('pyro', 'seasoned_pyromancer'), mtgCard('l1', 'forest'), mtgCard('l2', 'island')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island')], player_2: [] },
        });
        s = castPyromancer(s);
        const ans = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { discard: ['l1', 'l2'] } });
        expect(ans.error).toBeUndefined();
        s = drainStack(ans.state);
        expect(elementals(s)).toHaveLength(0);
    });

    // BATCHED token minter: two nonlands discarded → mintCreatureTokens(count:2)
    // mints two Elementals in one call; their ids must not collide.
    it('BATCHED: discarding two nonlands makes two distinct Elementals', () => {
        let s = makeState({
            floating: { player_1: 'CRR', player_2: '' },
            hand: { player_1: [mtgCard('pyro', 'seasoned_pyromancer'), mtgCard('s1', 'shock'), mtgCard('s2', 'shock')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island')], player_2: [] },
        });
        s = castPyromancer(s);
        const ans = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { discard: ['s1', 's2'] } });
        expect(ans.error).toBeUndefined();
        s = drainStack(ans.state);
        const e = elementals(s);
        expect(e).toHaveLength(2);
        expect(new Set(e.map(c => c.id)).size).toBe(2); // distinct ids
    });

    it('kindle validation: the discard must be two distinct cards actually in hand', () => {
        let s = makeState({
            floating: { player_1: 'CRR', player_2: '' },
            hand: { player_1: [mtgCard('pyro', 'seasoned_pyromancer'), mtgCard('a', 'forest'), mtgCard('b', 'shock')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island')], player_2: [] },
        });
        s = castPyromancer(s);
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { discard: ['a', 'a'] } }).error).toBeTruthy();       // not distinct
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { discard: ['a'] } }).error).toBeTruthy();            // wrong count
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { discard: ['a', 'ghost'] } }).error).toBeTruthy();   // not in hand
    });

    it('kindle with a one-card hand only discards one (min(2, |hand|))', () => {
        let s = makeState({
            floating: { player_1: 'CRR', player_2: '' },
            hand: { player_1: [mtgCard('pyro', 'seasoned_pyromancer'), mtgCard('only', 'shock')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island')], player_2: [] },
        });
        s = castPyromancer(s); // after cast, hand = ['only']
        const ans = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { discard: ['only'] } });
        expect(ans.error).toBeUndefined();
        s = drainStack(ans.state);
        expect(elementals(s)).toHaveLength(1); // 'only' is a nonland (shock)
    });

    it('flashfire: {3}{R}{R} exiling the Pyromancer from the graveyard makes two Elementals', () => {
        let s = makeState({
            floating: { player_1: 'CCCRR', player_2: '' },
            graveyard: { player_1: [mtgCard('pyro', 'seasoned_pyromancer')], player_2: [] },
        });
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'pyro', abilityKey: 'flashfire' });
        expect(r.error).toBeUndefined();
        s = drainStack(r.state);
        expect(elementals(s)).toHaveLength(2);
        expect(new Set(elementals(s).map(c => c.id)).size).toBe(2);
        expect(s.fields.exile.player_1!.some(c => c.id === 'pyro')).toBe(true); // exiled as the cost
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'pyro')).toBe(false);
    });

    it('flashfire is rejected without the full {3}{R}{R}', () => {
        const s = makeState({
            floating: { player_1: 'CRR', player_2: '' }, // only 3 mana
            graveyard: { player_1: [mtgCard('pyro', 'seasoned_pyromancer')], player_2: [] },
        });
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'pyro', abilityKey: 'flashfire' }).error).toBeTruthy();
    });
});
