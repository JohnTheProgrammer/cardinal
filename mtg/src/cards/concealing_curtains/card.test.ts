// Per-card oracle test for Concealing Curtains // Revealing Eye. Shared driver
// + toolkit come from the MTG test harness (see src/dsls/mtg/tests/harness.ts).
import { MState, mtgCard, makeState, act, hasKeyword, MtgCardInstance } from '../../tests/harness.js';

const curtains = (id: string, counters: Record<string, unknown> = {}) =>
    ({ ...mtgCard(id, 'concealing_curtains'), counters: { tapped: false, summoningSickness: false, source: id, ...counters } } as MtgCardInstance);

const resolveStack = (s: MState): MState => {
    for (let i = 0; i < 30 && s.fields.stack.length > 0; i++) {
        if (s.fields.pending_choices.length > 0) break;
        const r = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!);
        if (r.error) throw new Error(r.error);
        s = r.state;
    }
    return s;
};

describe('Concealing Curtains // Revealing Eye', () => {
    it('front face has Defender', () => {
        const s = makeState({ battlefield: { player_1: [curtains('cc')], player_2: [] } });
        expect(hasKeyword(s, s.fields.battlefield.player_1![0]!, 'defender')).toBe(true);
    });

    it('{2}{B} transform (sorcery-only) flips it to Revealing Eye with Menace and posts the reveal trigger', () => {
        let s = makeState({
            floating: { player_1: 'CCB', player_2: '' },
            battlefield: { player_1: [curtains('cc')], player_2: [] },
            hand: { player_1: [], player_2: [mtgCard('h1', 'grizzly_bears'), mtgCard('h2', 'island')] },
        });
        const act1 = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'cc', abilityKey: 'open' });
        expect(act1.error).toBeUndefined();
        s = resolveStack(act1.state);
        const eye = s.fields.battlefield.player_1!.find(c => c.id === 'cc')!;
        expect(eye.entityId).toBe('revealing_eye');
        expect(hasKeyword(s, eye, 'menace')).toBe(true);
        // The transform trigger posted the extract choice to the controller.
        expect(s.fields.pending_choices[0]?.entityId).toBe('concealing_curtains_extract');
    });

    it('reveal: choosing a nonland card makes them discard it, then draw', () => {
        let s = makeState({
            floating: { player_1: 'CCB', player_2: '' },
            battlefield: { player_1: [curtains('cc')], player_2: [] },
            hand: { player_1: [], player_2: [mtgCard('h1', 'grizzly_bears'), mtgCard('h2', 'island')] },
            deck: { player_2: [mtgCard('d1', 'mountain')] },
        });
        s = resolveStack(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'cc', abilityKey: 'open' }).state);
        // A land does not qualify.
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'h2' } }).error).toMatch(/is a land/i);
        const done = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'h1' } });
        expect(done.error).toBeUndefined();
        s = done.state;
        expect((s.fields.graveyard.player_2 || []).some(c => c.id === 'h1')).toBe(true); // discarded
        expect((s.fields.hand.player_2 || []).some(c => c.id === 'd1')).toBe(true);      // drew
    });

    it('decline arm: choosing no card ("may") means no discard and no draw', () => {
        let s = makeState({
            floating: { player_1: 'CCB', player_2: '' },
            battlefield: { player_1: [curtains('cc')], player_2: [] },
            hand: { player_1: [], player_2: [mtgCard('h1', 'grizzly_bears')] },
            deck: { player_2: [mtgCard('d1', 'mountain')] },
        });
        s = resolveStack(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'cc', abilityKey: 'open' }).state);
        const done = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: null } });
        expect(done.error).toBeUndefined();
        s = done.state;
        expect((s.fields.graveyard.player_2 || []).length).toBe(0); // no discard
        expect((s.fields.hand.player_2 || []).some(c => c.id === 'h1')).toBe(true); // hand intact
        expect((s.fields.deck.player_2 || []).some(c => c.id === 'd1')).toBe(true); // no draw
    });

    it('two Curtains transforming each fire their own reveal trigger exactly once (no choice-id collision)', () => {
        let s = makeState({
            floating: { player_1: 'CCBCCB', player_2: '' },
            battlefield: { player_1: [curtains('cc1'), curtains('cc2')], player_2: [] },
            hand: { player_1: [], player_2: [mtgCard('a', 'grizzly_bears'), mtgCard('b', 'shock')] },
            deck: { player_2: [mtgCard('d1', 'mountain'), mtgCard('d2', 'mountain')] },
        });
        // First transform → its reveal trigger holds the game with an extract choice.
        s = resolveStack(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'cc1', abilityKey: 'open' }).state);
        expect(s.fields.pending_choices).toHaveLength(1);
        const first = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'a' } });
        expect(first.error).toBeUndefined();
        s = first.state;
        // Second transform → a fresh, distinct reveal choice (id did not collide).
        s = resolveStack(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'cc2', abilityKey: 'open' }).state);
        expect(s.fields.pending_choices).toHaveLength(1);
        const second = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'b' } });
        expect(second.error).toBeUndefined();
        s = second.state;
        expect((s.fields.graveyard.player_2 || []).map(c => c.id).sort()).toEqual(['a', 'b']); // both discarded
    });
});
