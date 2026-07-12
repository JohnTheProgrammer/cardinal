// Per-card oracle test, co-located with the card def. Reference pattern for
// the ETB library-search trigger flow: elite_spellbinder/card.test.ts (cast,
// then drainStack straight through to the pending choice).
import { MState, makeState, mtgCard, act, drainStack, castingCost } from '../../tests/harness.js';

const enter = (s: MState) => {
    const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'ss' });
    expect(cast.error).toBeUndefined();
    return drainStack(cast.state);
};

describe('Spellseeker — ETB search for an instant or sorcery MV<=2', () => {
    // DIVERGENCE (fixed): the def previously read manaCost: '1UU' (double-blue),
    // but the oracle cost is {2}{U} — a single U pip + 2 generic. Fixed in
    // card.ts; this pins it so a regression fails loudly.
    it('costs {2}{U}, not {1}{U}{U}', () => {
        const s = makeState({ hand: { player_1: [mtgCard('ss', 'spellseeker')], player_2: [] } });
        const ss = s.fields.hand.player_1!.find(c => c.id === 'ss')!;
        expect(castingCost(s, ss, 'player_1')).toBe('2U');
    });

    it('finds an eligible MV-2 instant, revealing it into hand and shuffling', () => {
        let s = makeState({
            floating: { player_1: 'UUU', player_2: '' },
            hand: { player_1: [mtgCard('ss', 'spellseeker')], player_2: [] },
            deck: { player_1: [mtgCard('shock1', 'shock'), mtgCard('bolt1', 'lightning_strike')], player_2: [] },
        });
        s = enter(s);
        expect(s.fields.pending_choices[0]!.entityId).toMatch(/search/i);
        const answered = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: 'bolt1' } });
        expect(answered.error).toBeUndefined();
        s = answered.state;
        expect(s.fields.hand.player_1!.some(c => c.id === 'bolt1')).toBe(true);
        expect(s.fields.deck.player_1).toHaveLength(1); // shock1 shuffled back
    });

    it('excludes a card with mana value greater than 2', () => {
        let s = makeState({
            floating: { player_1: 'UUU', player_2: '' },
            hand: { player_1: [mtgCard('ss', 'spellseeker')], player_2: [] },
            deck: { player_1: [mtgCard('dmn', 'damnation')], player_2: [] }, // MV 4
        });
        s = enter(s);
        const bad = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: 'dmn' } });
        expect(bad.error).toBeTruthy();
    });

    it('is optional — may decline to search', () => {
        let s = makeState({
            floating: { player_1: 'UUU', player_2: '' },
            hand: { player_1: [mtgCard('ss', 'spellseeker')], player_2: [] },
            deck: { player_1: [mtgCard('shock1', 'shock')], player_2: [] },
        });
        s = enter(s);
        const declined = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: null } });
        expect(declined.error).toBeUndefined();
        expect(declined.state.fields.hand.player_1!.some(c => c.id === 'shock1')).toBe(false);
        expect(declined.state.fields.deck.player_1).toHaveLength(1);
    });
});
