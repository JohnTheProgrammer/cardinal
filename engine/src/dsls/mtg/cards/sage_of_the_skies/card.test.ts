// Per-card oracle test. "When you cast this spell, if you've cast another
// spell this turn, copy this spell. (The copy becomes a token.) Flying,
// lifelink." — cast trigger, not a resolution trigger: the copy is minted at
// CAST_SPELL time, riding onto the stack above the original.
import { MState, makeState, mtgCard, act, drainStack, calculatePower, calculateToughness, hasKeyword } from '../../tests/harness.js';

describe("Sage of the Skies — copies itself as a token if it's your second spell this turn", () => {
    it('does NOT copy when cast as the first spell of the turn', () => {
        let s: MState = makeState({
            floating: { player_1: 'WWW' },
            hand: { player_1: [mtgCard('sage', 'sage_of_the_skies')] },
        });
        const r = act(s, 'CAST_SPELL', 'player_1', { cardId: 'sage' });
        expect(r.error).toBeUndefined();
        s = r.state;
        expect(s.fields.stack).toHaveLength(1); // only the original — no copy minted
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        const perms = s.fields.battlefield.player_1!.filter(c => c.entityId === 'sage_of_the_skies');
        expect(perms).toHaveLength(1);
        expect(calculatePower(s, perms[0]!)).toBe(2);
        expect(calculateToughness(s, perms[0]!)).toBe(3);
        expect(hasKeyword(s, perms[0]!, 'flying')).toBe(true);
        expect(hasKeyword(s, perms[0]!, 'lifelink')).toBe(true);
    });

    it("copies itself (as a token) when it's the second spell cast this turn", () => {
        let s: MState = makeState({
            floating: { player_1: 'UWWW' },
            hand: { player_1: [mtgCard('o1', 'opt'), mtgCard('sage', 'sage_of_the_skies')] },
            deck: { player_1: [mtgCard('pd1', 'island')] },
        });
        // First spell: Opt (cast + resolve fully before the second cast, to
        // keep the two casts unambiguous about ordering).
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'o1' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // Opt resolves → scry choice
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { toBottom: false } }).state; // draw

        // Second spell: Sage of the Skies — the copy trigger should fire now.
        const r = act(s, 'CAST_SPELL', 'player_1', { cardId: 'sage' });
        expect(r.error).toBeUndefined();
        s = r.state;
        expect(s.fields.stack).toHaveLength(2); // original + copy
        const copy = s.fields.stack.find(c => c.id !== 'sage' && c.entityId === 'sage_of_the_skies');
        expect(copy?.isToken).toBe(true);

        // copy_retarget: no targets to reassign — keep inherited (none).
        const pc = s.fields.pending_choices[0];
        expect(pc?.entityId).toBe('copy_retarget');
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: null } }).state;
        s = drainStack(s);

        const perms = s.fields.battlefield.player_1!.filter(c => c.entityId === 'sage_of_the_skies');
        expect(perms).toHaveLength(2); // the real permanent + the token copy
        expect(perms.filter(c => c.isToken === true)).toHaveLength(1);
        expect(perms.filter(c => c.isToken !== true)).toHaveLength(1);
        for (const p of perms) {
            expect(calculatePower(s, p)).toBe(2);
            expect(calculateToughness(s, p)).toBe(3);
        }
    });
});
