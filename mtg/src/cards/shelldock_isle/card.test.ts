// Per-card oracle test for Shelldock Isle (co-located with card.ts).
// Oracle: Hideaway 4 (look at top 4, exile one face down, rest to bottom
// random); enters tapped; {T}: Add {U}; {U},{T}: play the hidden card free if
// a library has ≤20 cards. Driver + toolkit from the harness.
import { MState, mtgCard, makeState, act, drainStack, playerView, mtgDsl } from '../../tests/harness.js';

const untapIsle = (s: MState, id: string): MState => ({
    ...s, fields: { ...s.fields, battlefield: { ...s.fields.battlefield,
        player_1: s.fields.battlefield.player_1!.map(c => c.id === id ? { ...c, counters: { ...c.counters, tapped: false } } : c) } },
} as MState);

describe('Shelldock Isle — hideaway 4 + gated free-play', () => {
    it('hideaway stashes one of four face down (rest bottomed), then unveil plays it free', () => {
        let s = makeState({
            floating: { player_1: 'U', player_2: '' },
            hand: { player_1: [mtgCard('isle', 'shelldock_isle')], player_2: [] },
            deck: { player_1: [mtgCard('h1', 'sol_ring'), mtgCard('h2', 'island'),
                mtgCard('h3', 'island'), mtgCard('h4', 'island'), mtgCard('h5', 'forest')], player_2: [] },
        });
        s = act(s, 'PLAY_LAND', 'player_1', { cardId: 'isle' }).state;
        s = drainStack(s, (st, pc) => pc.entityId === 'shelldock_isle_stash'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'h1' } }).state : null);
        const hidden = s.fields.exile.player_1!.find(c => c.id === 'h1')!;
        expect(hidden.counters!.hideawayBy).toBe('isle');
        expect(s.fields.deck.player_1!).toHaveLength(4); // h5 + three bottomed
        // Face down: only the controller sees it; the opponent gets no stub.
        expect(hidden.visibility).toEqual(['player_1']);
        expect(playerView(mtgDsl, s, 'player_2').fields.exile.player_1!.some(c => c.id === 'h1')).toBe(false);
        expect(playerView(mtgDsl, s, 'player_1').fields.exile.player_1!.some(c => c.id === 'h1')).toBe(true);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'isle')!.counters!.tapped).toBe(true); // enters tapped

        // Untap and unveil: reveals to everyone and grants the free play.
        s = untapIsle(s, 'isle');
        const unveil = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'isle', abilityKey: 'unveil', targets: [], payment: {} });
        expect(unveil.error).toBeUndefined();
        s = drainStack(unveil.state);
        expect(playerView(mtgDsl, s, 'player_2').fields.exile.player_1!.some(c => c.id === 'h1')).toBe(true); // revealed
        const free = act(s, 'CAST_SPELL', 'player_1', { cardId: 'h1', method: 'granted' });
        expect(free.error).toBeUndefined();
        s = act(free.state, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'h1')).toBe(true); // Sol Ring played for free
    });

    it('unveil is rejected when every library has more than 20 cards, and when nothing is hidden', () => {
        // Gate closed: both libraries hold 22 cards (>20).
        const big = (pid: string, n: number) => Array.from({ length: n }, (_, i) => mtgCard(`${pid}d${i}`, 'island'));
        let s = makeState({
            floating: { player_1: 'U', player_2: '' },
            hand: { player_1: [mtgCard('isle', 'shelldock_isle')], player_2: [] },
            deck: { player_1: big('a', 22), player_2: big('b', 22) },
        });
        s = act(s, 'PLAY_LAND', 'player_1', { cardId: 'isle' }).state;
        s = drainStack(s, (st, pc) => pc.entityId === 'shelldock_isle_stash'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { card: st.fields.deck.player_1![0]!.id } }).state : null);
        expect(s.fields.deck.player_1!.length).toBeGreaterThan(20); // still 21 → gate closed
        s = untapIsle(s, 'isle');
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'isle', abilityKey: 'unveil', targets: [], payment: {} }).error)
            .toMatch(/twenty or fewer/i);

        // No card hidden under a bare isle → unveil rejects even with the gate open.
        let bare = makeState({
            floating: { player_1: 'U', player_2: '' },
            battlefield: { player_1: [{ ...mtgCard('isle2', 'shelldock_isle'), counters: { tapped: false } }], player_2: [] },
        });
        expect(act(bare, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'isle2', abilityKey: 'unveil', targets: [], payment: {} }).error)
            .toMatch(/hidden/i);
    });

    it('totality: entering with an empty library posts no stash choice and enters tapped', () => {
        let s = makeState({
            hand: { player_1: [mtgCard('isle', 'shelldock_isle')], player_2: [] },
            deck: { player_1: [], player_2: [] },
        });
        const play = act(s, 'PLAY_LAND', 'player_1', { cardId: 'isle' });
        expect(play.error).toBeUndefined();
        s = drainStack(play.state);
        expect(s.fields.pending_choices).toHaveLength(0);
        const isle = s.fields.battlefield.player_1!.find(c => c.id === 'isle')!;
        expect(isle.counters!.tapped).toBe(true);
    });
});
