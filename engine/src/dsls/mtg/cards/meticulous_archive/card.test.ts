// Per-card oracle test for Meticulous Archive: a tapped Plains Island dual
// (taps for W or U) that surveils 1 on entry — NOT scry, NOT a draw. The
// basic land subtypes matter for Domain cards (e.g. leyline_binding) counting
// basic land types among lands you control. Reference pattern (factory-built
// via surveilLand): hedge_maze/card.test.ts, commercial_district/card.test.ts.
import { MState, makeState, mtgCard, act, drainStack, currentSubtypes } from '../../tests/harness.js';

describe('Meticulous Archive — tapped Plains Island dual, surveil 1 (not scry) on entry', () => {
    it('enters tapped, carries the Plains and Island subtypes, and surveils exactly 1 (keep-on-top option)', () => {
        let s: MState = makeState({
            deck: { player_1: [mtgCard('junk', 'shock'), mtgCard('keep', 'island')], player_2: [] },
            hand: { player_1: [mtgCard('ma', 'meticulous_archive')], player_2: [] },
        });
        s = act(s, 'PLAY_LAND', 'player_1', { cardId: 'ma' }).state;
        const onField = s.fields.battlefield.player_1!.find(c => c.id === 'ma')!;
        expect(onField.counters?.tapped).toBe(true); // "This land enters tapped."
        expect(currentSubtypes(s, onField)).toEqual(expect.arrayContaining(['Plains', 'Island']));
        s = drainStack(s); // the ETB surveil trigger resolves off the stack (CR 603.3)
        expect(s.fields.pending_choices[0]!.entityId).toBe('surveil'); // surveil, not scry/draw
        // Keep the revealed card on top (decline to bin it).
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { toGraveyard: false } }).state;
        expect(s.fields.graveyard.player_1!).toHaveLength(0);
        expect(s.fields.deck.player_1![0]!.id).toBe('junk'); // stayed on top
        expect(s.fields.hand.player_1!).toHaveLength(0); // no draw happened — this is surveil, not scry/cycling
    });

    it('surveil can also send the revealed card to the graveyard', () => {
        let s: MState = makeState({
            deck: { player_1: [mtgCard('junk', 'shock'), mtgCard('keep', 'island')], player_2: [] },
            hand: { player_1: [mtgCard('ma', 'meticulous_archive')], player_2: [] },
        });
        s = act(s, 'PLAY_LAND', 'player_1', { cardId: 'ma' }).state;
        s = drainStack(s);
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { toGraveyard: true } }).state;
        expect(s.fields.graveyard.player_1!.map(c => c.id)).toEqual(['junk']);
        expect(s.fields.deck.player_1![0]!.id).toBe('keep');
    });

    it('taps for W or U once untapped', () => {
        const s = makeState({
            battlefield: { player_1: [{ ...mtgCard('ma', 'meticulous_archive'), counters: { tapped: false } }], player_2: [] },
        });
        const w = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'ma', abilityKey: 'w' });
        expect(w.error).toBeUndefined();
        expect(w.state.counters.floating_mana.player_1).toBe('W');
        const u = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'ma', abilityKey: 'u' });
        expect(u.error).toBeUndefined();
        expect(u.state.counters.floating_mana.player_1).toBe('U');
    });
});
