// Per-card oracle test for Emergent Ultimatum — STRICT cast window: the
// unbinned piles are cast DURING the resolution (window_cast pick, any
// order) or never; a declined card carries no lingering permission.
import { MState, mtgCard, makeState, act, drainStack } from '../../tests/harness.js';

const submit = (s: MState, pid: string, answer: unknown) => {
    const pc = (s.fields.pending_choices ?? [])[0]!;
    expect(pc).toBeDefined();
    const r = act(s, 'SUBMIT_CHOICE', pid, { choiceId: pc.id, answer });
    if (r.error) throw new Error(`submit: ${r.error}`);
    return r.state;
};

describe('Emergent Ultimatum — the during-resolution window (no divergence)', () => {
    it('declining in the window kills the permission for good', () => {
        let s = makeState({
            floating: { player_1: 'BBGGGUU', player_2: '' },
            hand: { player_1: [mtgCard('eu', 'emergent_ultimatum')], player_2: [] },
            deck: { player_1: [mtgCard('p1', 'omniscience'), mtgCard('p2', 'peer_into_the_abyss'), mtgCard('p3', 'sunspine_lynx'), mtgCard('p4', 'forest')], player_2: [] },
        });
        const r = act(s, 'CAST_SPELL', 'player_1', { cardId: 'eu' });
        if (r.error) throw new Error(r.error);
        s = drainStack(r.state);
        s = drainStack(submit(s, 'player_1', { cardIds: ['p1', 'p2', 'p3'] }));
        s = drainStack(submit(s, 'player_2', { card: 'p2' })); // opponent bins the Peer
        // The window pick over the remaining two — decline EVERYTHING.
        expect((s.fields.pending_choices ?? [])[0]?.entityId).toBe('window_cast');
        s = drainStack(submit(s, 'player_1', {}));
        // Both survivors are dead in exile: no 'granted' cast, no default cast.
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'p1', method: 'granted' }).error).toBeTruthy();
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'p3', method: 'granted' }).error).toBeTruthy();
        expect(s.fields.exile.player_1!.map(c => c.id).sort()).toEqual(['eu', 'p1', 'p3']);
    });

    it('casting in the window works targetless and targeted, in any order', () => {
        let s = makeState({
            floating: { player_1: 'BBGGGUU', player_2: '' },
            hand: { player_1: [mtgCard('eu', 'emergent_ultimatum')], player_2: [] },
            deck: { player_1: [mtgCard('p1', 'omniscience'), mtgCard('p2', 'peer_into_the_abyss'), mtgCard('p3', 'sunspine_lynx'), mtgCard('p4', 'forest'), mtgCard('p5', 'island')], player_2: [] },
        });
        const r = act(s, 'CAST_SPELL', 'player_1', { cardId: 'eu' });
        if (r.error) throw new Error(r.error);
        s = drainStack(r.state);
        s = drainStack(submit(s, 'player_1', { cardIds: ['p1', 'p2', 'p3'] }));
        s = drainStack(submit(s, 'player_2', { card: 'p3' })); // bins the Lynx
        // Cast the TARGETED Peer first, then Omniscience — order is free.
        s = submit(s, 'player_1', { card: 'p2', targets: ['player_1'] });
        expect((s.fields.pending_choices ?? [])[0]?.entityId).toBe('window_cast');
        s = drainStack(submit(s, 'player_1', { card: 'p1' }));
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'p1')).toBe(true); // Omniscience resolved
        expect((s.fields.graveyard.player_1 ?? []).map(c => c.id)).toContain('p2'); // Peer resolved
    });
});
