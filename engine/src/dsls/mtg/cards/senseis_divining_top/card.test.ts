// Per-card oracle test for Sensei's Divining Top. Oracle:
//   {1}: Look at the top three cards of your library, then put them back in any order.
//   {T}: Draw a card, then put this artifact on top of its owner's library.
import { MState, mtgCard, makeState, act, drainStack, MtgCardInstance } from '../../tests/harness.js';

const top = (id: string, extra: Record<string, unknown> = {}) =>
    ({ ...mtgCard(id, 'senseis_divining_top'), counters: { tapped: false, ...extra } }) as MtgCardInstance;
const card = (id: string) => mtgCard(id, 'island');

describe("Sensei's Divining Top", () => {
    it('{1}: peek reorders the top three — the first id in the answer ends on top', () => {
        let s = makeState({
            floating: { player_1: 'C', player_2: '' },
            battlefield: { player_1: [top('sdt')], player_2: [] },
            deck: { player_1: [card('d1'), card('d2'), card('d3'), card('d4')], player_2: [] },
        });
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'sdt', abilityKey: 'peek' });
        expect(r.error).toBeUndefined();
        s = drainStack(r.state);
        const arrange = s.fields.pending_choices.find(c => c.entityId === 'senseis_divining_top_arrange');
        expect(arrange).toBeDefined();
        expect(arrange!.counters!.n).toBe(3);
        // Reverse the current top three: d3 should end on top.
        const done = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { order: ['d3', 'd2', 'd1'] } });
        expect(done.error).toBeUndefined();
        s = done.state;
        expect(s.fields.deck.player_1!.slice(0, 3).map(c => c.id)).toEqual(['d3', 'd2', 'd1']);
        expect(s.fields.deck.player_1!.map(c => c.id)).toContain('d4'); // untouched
    });

    it('arrange rejects a non-permutation of the looked-at cards', () => {
        let s = makeState({
            floating: { player_1: 'C', player_2: '' },
            battlefield: { player_1: [top('sdt')], player_2: [] },
            deck: { player_1: [card('d1'), card('d2'), card('d3')], player_2: [] },
        });
        s = drainStack(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'sdt', abilityKey: 'peek' }).state);
        expect(s.fields.pending_choices.some(c => c.entityId === 'senseis_divining_top_arrange')).toBe(true);
        // 'd99' was never on top → not a permutation.
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { order: ['d1', 'd2', 'd99'] } }).error).toBeTruthy();
        // Identity order is always a satisfiable answer (totality).
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { order: ['d1', 'd2', 'd3'] } }).error).toBeUndefined();
    });

    it('{T}: spin draws a card, then puts the Top back on top of the library', () => {
        let s = makeState({
            battlefield: { player_1: [top('sdt')], player_2: [] },
            deck: { player_1: [card('d1'), card('d2')], player_2: [] },
        });
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'sdt', abilityKey: 'spin' });
        expect(r.error).toBeUndefined();
        s = drainStack(r.state);
        expect(s.fields.hand.player_1!.map(c => c.id)).toContain('d1'); // drew the old top
        expect(s.fields.deck.player_1![0]!.id).toBe('sdt');            // Top now on top of library
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'sdt')).toBe(false); // left the battlefield
    });

    it('peek with an empty library is a no-op (no arrange choice, no error)', () => {
        let s = makeState({
            floating: { player_1: 'C', player_2: '' },
            battlefield: { player_1: [top('sdt')], player_2: [] },
            deck: { player_1: [], player_2: [] },
        });
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'sdt', abilityKey: 'peek' });
        expect(r.error).toBeUndefined();
        s = drainStack(r.state);
        expect(s.fields.pending_choices.some(c => c.entityId === 'senseis_divining_top_arrange')).toBe(false);
    });

    // BATCHED choice-poster: two Tops each activate peek (both abilities live on
    // the stack at once). The arrange choice is uniq'd by the ability instance
    // id, so the two never collide.
    it('BATCHED: two Tops each post a distinct arrange choice (no id collision)', () => {
        let s = makeState({
            floating: { player_1: 'CC', player_2: '' },
            battlefield: { player_1: [top('topA'), top('topB')], player_2: [] },
            deck: { player_1: [card('d1'), card('d2'), card('d3'), card('d4')], player_2: [] },
        });
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'topA', abilityKey: 'peek' }).state;
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'topB', abilityKey: 'peek' }).state;
        const ids = new Set<string>();
        s = drainStack(s, (st, pc) => {
            if (pc.entityId !== 'senseis_divining_top_arrange') return null;
            ids.add(pc.id);
            const cur = (st.fields.deck.player_1 || []).slice(0, pc.counters!.n as number).map(c => c.id);
            const r = act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { order: cur } }); // identity
            if (r.error) throw new Error(r.error);
            return r.state;
        });
        expect(ids.size).toBe(2); // two distinct arrange choices
    });
});
