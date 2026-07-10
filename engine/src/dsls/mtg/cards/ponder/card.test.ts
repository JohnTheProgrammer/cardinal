// Per-card oracle test for Ponder. Look at the top three, reorder them (first
// on top) OR shuffle, then draw. Covers the reorder path (deterministic new top
// then draw), the shuffle path, the validate guard (must be a permutation), and
// the short-/empty-library totality edges. (Spell resolveEffect ⇒ the arrange
// choice-poster is stack-scoped, uniq = resolving instance id — see findings.)
import { MState, mtgCard, makeState, act, drainStack, handIds } from '../../tests/harness.js';

describe('Ponder — reorder the top three (or shuffle), then draw', () => {
    const resolveTo = (s: MState): MState => drainStack(act(s, 'CAST_SPELL', 'player_1', { cardId: 'pon' }).state);
    const arrange = (s: MState) => s.fields.pending_choices.find(c => c.entityId === 'ponder_arrange');

    it('reorder: the chosen order becomes the top, and the draw takes the new top card', () => {
        let s = resolveTo(makeState({
            floating: { player_1: 'U' },
            hand: { player_1: [mtgCard('pon', 'ponder')] },
            deck: { player_1: [mtgCard('a', 'island'), mtgCard('b', 'mountain'), mtgCard('c', 'forest'), mtgCard('rest', 'swamp')] },
        }));
        expect(arrange(s)).toBeDefined();
        // Put c on top, then a, then b. The follow-up draw pulls c.
        const r = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { order: ['c', 'a', 'b'] } });
        expect(r.error).toBeUndefined();
        s = drainStack(r.state);
        expect(handIds(s, 'player_1')).toContain('c'); // drew the new top
        expect(s.fields.deck.player_1!.map(c => c.id)).toEqual(['a', 'b', 'rest']); // remaining order
    });

    it('shuffle: library is shuffled and a card is drawn (counts move by one)', () => {
        let s = resolveTo(makeState({
            floating: { player_1: 'U' },
            hand: { player_1: [mtgCard('pon', 'ponder')] },
            deck: { player_1: ['a', 'b', 'c', 'rest'].map(id => mtgCard(id, 'island')) },
        }));
        expect(arrange(s)).toBeDefined();
        const r = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { shuffle: true } });
        expect(r.error).toBeUndefined();
        s = drainStack(r.state);
        expect(handIds(s, 'player_1')).toHaveLength(1); // drew one
        expect(s.fields.deck.player_1!).toHaveLength(3); // 4 − 1 drawn
    });

    it('validate: rejects an order that is not a permutation of the top three', () => {
        const s = resolveTo(makeState({
            floating: { player_1: 'U' },
            hand: { player_1: [mtgCard('pon', 'ponder')] },
            deck: { player_1: [mtgCard('a', 'island'), mtgCard('b', 'mountain'), mtgCard('c', 'forest')] },
        }));
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { order: ['a', 'b', 'x'] } }).error).toMatch(/permutation/i);
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { order: ['a', 'b'] } }).error).toMatch(/permutation/i);
    });

    it('short library (one card): n=1, reorder trivially and draw it', () => {
        let s = resolveTo(makeState({
            floating: { player_1: 'U' },
            hand: { player_1: [mtgCard('pon', 'ponder')] },
            deck: { player_1: [mtgCard('only', 'island')] },
        }));
        const a = arrange(s)!;
        expect(a.counters!.n).toBe(1);
        const r = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { order: ['only'] } });
        expect(r.error).toBeUndefined();
        s = drainStack(r.state);
        expect(handIds(s, 'player_1')).toContain('only');
        expect(s.fields.deck.player_1 || []).toHaveLength(0);
    });

    it('empty library (totality): the arrange choice is still satisfiable via shuffle, no crash', () => {
        let s = resolveTo(makeState({
            floating: { player_1: 'U' },
            hand: { player_1: [mtgCard('pon', 'ponder')] },
            deck: { player_1: [] },
        }));
        const a = arrange(s)!;
        expect(a.counters!.n).toBe(0);
        const r = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { shuffle: true } });
        expect(r.error).toBeUndefined();
        s = drainStack(r.state);
        expect(s.fields.pending_choices.some(c => c.entityId === 'ponder_arrange')).toBe(false); // resolved
    });
});
