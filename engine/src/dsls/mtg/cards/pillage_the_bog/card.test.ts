// Per-card oracle test for Pillage the Bog. X = twice the lands you control;
// look at the top X, take one, bottom the rest in a random order. Covers the
// X=2/X=4 dig, the X=1 auto-to-hand shortcut, the zero-lands / empty-deck
// no-ops, and the delve-answer validation. (Note: as a spell resolveEffect the
// choice-poster is stack-scoped and cannot co-fire in a settle batch; its
// postChoice uniq is the resolving instance id — see findings.)
import { MState, mtgCard, makeState, act, drainStack, handIds } from '../../tests/harness.js';

describe('Pillage the Bog — dig 2×lands, take one, bottom the rest', () => {
    const resolveTo = (s: MState): MState => drainStack(act(s, 'CAST_SPELL', 'player_1', { cardId: 'pil' }).state);

    it('one land → look at the top two, take one, bottom the other (kept card is deterministic here)', () => {
        let s = resolveTo(makeState({
            floating: { player_1: 'BG' },
            hand: { player_1: [mtgCard('pil', 'pillage_the_bog')] },
            battlefield: { player_1: [mtgCard('l1', 'forest')], player_2: [] },
            deck: { player_1: [mtgCard('t0', 'island'), mtgCard('t1', 'mountain'), mtgCard('rest', 'island')] },
        }));
        const delve = s.fields.pending_choices.find(c => c.entityId === 'pillage_the_bog_delve')!;
        expect(delve).toBeDefined();
        expect((delve.counters!.looked as string).split(',').sort()).toEqual(['t0', 't1']); // top X=2
        const r = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { toHand: 't0' } });
        expect(r.error).toBeUndefined();
        s = drainStack(r.state);
        expect(handIds(s, 'player_1')).toContain('t0');
        expect(s.fields.deck.player_1!.map(c => c.id)).toEqual(['rest', 't1']); // t1 bottomed (single ⇒ no shuffle)
    });

    it('two lands → look at the top four; one to hand, three bottomed with nothing lost', () => {
        let s = resolveTo(makeState({
            floating: { player_1: 'BG' },
            hand: { player_1: [mtgCard('pil', 'pillage_the_bog')] },
            battlefield: { player_1: [mtgCard('l1', 'forest'), mtgCard('l2', 'swamp')], player_2: [] },
            deck: { player_1: ['t0', 't1', 't2', 't3', 'rest'].map(id => mtgCard(id, 'island')) },
        }));
        const delve = s.fields.pending_choices.find(c => c.entityId === 'pillage_the_bog_delve')!;
        expect((delve.counters!.looked as string).split(',')).toHaveLength(4); // X=4
        const r = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { toHand: 't2' } });
        expect(r.error).toBeUndefined();
        s = drainStack(r.state);
        expect(handIds(s, 'player_1')).toContain('t2');
        expect(s.fields.deck.player_1!).toHaveLength(4); // rest + 3 bottomed
        expect(s.fields.deck.player_1!.map(c => c.id).sort()).toEqual(['rest', 't0', 't1', 't3']); // no card lost
    });

    it('X=1 shortcut (deck of one, one land): the single looked-at card goes straight to hand, no choice', () => {
        const s = resolveTo(makeState({
            floating: { player_1: 'BG' },
            hand: { player_1: [mtgCard('pil', 'pillage_the_bog')] },
            battlefield: { player_1: [mtgCard('l1', 'forest')], player_2: [] },
            deck: { player_1: [mtgCard('only', 'island')] },
        }));
        expect(s.fields.pending_choices.some(c => c.entityId === 'pillage_the_bog_delve')).toBe(false);
        expect(handIds(s, 'player_1')).toContain('only');
        expect(s.fields.deck.player_1 || []).toHaveLength(0);
    });

    it('zero lands → X=0, the spell resolves doing nothing (deck & hand untouched)', () => {
        const s = resolveTo(makeState({
            floating: { player_1: 'BG' },
            hand: { player_1: [mtgCard('pil', 'pillage_the_bog')] },
            battlefield: { player_1: [], player_2: [] },
            deck: { player_1: [mtgCard('a', 'island'), mtgCard('b', 'mountain')] },
        }));
        expect(s.fields.pending_choices.some(c => c.entityId === 'pillage_the_bog_delve')).toBe(false);
        expect(s.fields.deck.player_1!.map(c => c.id)).toEqual(['a', 'b']); // unchanged
        expect(handIds(s, 'player_1')).toHaveLength(0);
    });

    it('empty library → no-op, no choice, no crash (totality)', () => {
        const s = resolveTo(makeState({
            floating: { player_1: 'BG' },
            hand: { player_1: [mtgCard('pil', 'pillage_the_bog')] },
            battlefield: { player_1: [mtgCard('l1', 'forest'), mtgCard('l2', 'swamp')], player_2: [] },
            deck: { player_1: [] },
        }));
        expect(s.fields.pending_choices.some(c => c.entityId === 'pillage_the_bog_delve')).toBe(false);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'pil')).toBe(true); // spell resolved
    });

    it('validate: rejects a toHand that was not among the looked-at cards', () => {
        const s = resolveTo(makeState({
            floating: { player_1: 'BG' },
            hand: { player_1: [mtgCard('pil', 'pillage_the_bog')] },
            battlefield: { player_1: [mtgCard('l1', 'forest')], player_2: [] },
            deck: { player_1: [mtgCard('t0', 'island'), mtgCard('t1', 'mountain'), mtgCard('rest', 'island')] },
        }));
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { toHand: 'rest' } }).error).toMatch(/looked-at/i);
    });
});
