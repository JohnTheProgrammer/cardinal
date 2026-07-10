// Per-card oracle test for Fabled Passage.
// Oracle: "{T}, Sacrifice this land: Search your library for a basic land card,
// put it onto the battlefield tapped, then shuffle. Then if you control four or
// more lands, untap that land."
import { MState, mtgCard, makeState, act } from '../../tests/harness.js';

const readyLand = (id: string, entityId: string) =>
    ({ ...mtgCard(id, entityId), counters: { tapped: false } });

// Activate the fetch ability and pass priority so it resolves and posts the search.
const activateFetch = (s: MState): MState => {
    const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'fp', abilityKey: 'fetch' });
    expect(r.error).toBeUndefined();
    let t = r.state;
    t = act(t, 'EXCHANGE_PRIORITY', 'player_1').state;
    t = act(t, 'EXCHANGE_PRIORITY', 'player_2').state;
    return t;
};

describe('Fabled Passage — fetch a basic, tapped; untap it if you control 4+ lands', () => {
    it('sacrifices itself and fetches a basic land onto the battlefield TAPPED (fewer than 4 lands)', () => {
        let s = makeState({
            deck: { player_1: [mtgCard('swp', 'swamp'), mtgCard('isl', 'island')], player_2: [] },
            battlefield: { player_1: [readyLand('fp', 'fabled_passage')], player_2: [] },
        });
        s = activateFetch(s);
        // Fabled Passage is sacrificed as a cost.
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'fp')).toBe(true);
        const sub = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: 'swp' } });
        expect(sub.error).toBeUndefined();
        s = sub.state;
        const fetched = s.fields.battlefield.player_1!.find(c => c.id === 'swp')!;
        expect(fetched).toBeDefined();
        // Only 1 land now (fp was sacrificed) → stays tapped.
        expect(fetched.counters!.tapped).toBe(true);
    });

    it('untaps the fetched land when you control four or more lands (counting the fetched one)', () => {
        // Three other lands on the battlefield besides Fabled Passage. After sac,
        // three remain; the fetched land is the 4th → untap it.
        let s = makeState({
            deck: { player_1: [mtgCard('swp', 'swamp')], player_2: [] },
            battlefield: { player_1: [
                readyLand('fp', 'fabled_passage'),
                readyLand('l1', 'forest'), readyLand('l2', 'forest'), readyLand('l3', 'forest'),
            ], player_2: [] },
        });
        s = activateFetch(s);
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: 'swp' } }).state;
        const fetched = s.fields.battlefield.player_1!.find(c => c.id === 'swp')!;
        expect(fetched.counters!.tapped).toBe(false); // untapped: 3 remaining + fetched = 4
    });

    it('boundary: with exactly two other lands, the fetched land is only the 3rd → stays tapped', () => {
        let s = makeState({
            deck: { player_1: [mtgCard('swp', 'swamp')], player_2: [] },
            battlefield: { player_1: [
                readyLand('fp', 'fabled_passage'),
                readyLand('l1', 'forest'), readyLand('l2', 'forest'),
            ], player_2: [] },
        });
        s = activateFetch(s);
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: 'swp' } }).state;
        const fetched = s.fields.battlefield.player_1!.find(c => c.id === 'swp')!;
        expect(fetched.counters!.tapped).toBe(true); // 2 remaining + fetched = 3 < 4
    });

    it('can only fetch a BASIC land — a nonbasic is not a legal choice', () => {
        let s = makeState({
            // triome is a nonbasic land; only the basic 'swamp' is fetchable.
            deck: { player_1: [mtgCard('nonbasic', 'blazemire_verge'), mtgCard('swp', 'swamp')], player_2: [] },
            battlefield: { player_1: [readyLand('fp', 'fabled_passage')], player_2: [] },
        });
        s = activateFetch(s);
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: 'nonbasic' } }).error).toBeDefined();
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: 'swp' } }).error).toBeUndefined();
    });

    it('empty-universe / no basic in library: the search may be declined (find nothing), still shuffles', () => {
        let s = makeState({
            deck: { player_1: [mtgCard('isl_nonbasic', 'blazemire_verge')], player_2: [] },
            battlefield: { player_1: [readyLand('fp', 'fabled_passage')], player_2: [] },
        });
        s = activateFetch(s);
        // Decline arm: find nothing (cardId null) is a legal answer (totality).
        const sub = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: null } });
        expect(sub.error).toBeUndefined();
        s = sub.state;
        expect(s.fields.battlefield.player_1!.some(c => c.entityId === 'blazemire_verge')).toBe(false);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'fp')).toBe(true); // still sacrificed
    });

    it('BATCHED: two Fabled Passages activated and resolved in turn each fetch independently', () => {
        // Two separate fetches; the second sees the board the first left (more
        // lands), so its untap decision is computed against the live snapshot.
        let s = makeState({
            deck: { player_1: [mtgCard('swp', 'swamp'), mtgCard('mtn', 'mountain')], player_2: [] },
            battlefield: { player_1: [
                readyLand('fp', 'fabled_passage'), mtgCard('fp2', 'fabled_passage'),
                readyLand('l1', 'forest'),
            ], player_2: [] },
        });
        // First fetch: after sac, 1 fabled passage (fp2) + l1 remain = 2, fetched swp = 3rd → tapped.
        s = activateFetch(s);
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: 'swp' } }).state;
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'swp')!.counters!.tapped).toBe(true);
        // Second fetch (fp2, which entered ready in makeState — give it untapped).
        s = { ...s, fields: { ...s.fields, battlefield: { ...s.fields.battlefield,
            player_1: s.fields.battlefield.player_1!.map(c => c.id === 'fp2' ? { ...c, counters: { ...(c.counters ?? {}), tapped: false } } : c) } } };
        let r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'fp2', abilityKey: 'fetch' });
        expect(r.error).toBeUndefined();
        s = r.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        // Now lands present before fetch: l1, swp (fp2 sacrificed) = 2, fetched mtn = 3rd → still tapped.
        const sub = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: 'mtn' } });
        expect(sub.error).toBeUndefined();
        s = sub.state;
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'mtn')!.counters!.tapped).toBe(true);
        expect(s.fields.graveyard.player_1!.filter(c => c.entityId === 'fabled_passage')).toHaveLength(2);
    });
});
