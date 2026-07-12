// Per-card oracle test, co-located with the card def. Factory-built via
// surveilLand('commercial_district', ..., ['Mountain', 'Forest']) — audited
// against src/dsls/mtg/cards/shared/lands.ts.
import { MState, makeState, mtgCard, act, drainStack } from '../../tests/harness.js';

describe('Commercial District — tapped Mountain Forest dual, surveil 1 on entry', () => {
    it('enters tapped, taps for R or G, and surveils 1', () => {
        let s: MState = makeState({
            deck: { player_1: [mtgCard('junk', 'shock'), mtgCard('keep', 'island')], player_2: [] },
            hand: { player_1: [mtgCard('cd', 'commercial_district')], player_2: [] },
        });
        s = act(s, 'PLAY_LAND', 'player_1', { cardId: 'cd' }).state;
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'cd')!.counters?.tapped).toBe(true);
        s = drainStack(s); // the ETB surveil trigger resolves off the stack
        expect(s.fields.pending_choices[0]!.entityId).toBe('surveil');
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { toGraveyard: true } }).state;
        expect(s.fields.graveyard.player_1!.map(c => c.id)).toEqual(['junk']);
        expect(s.fields.deck.player_1![0]!.id).toBe('keep');
    });

    it('taps for R or G once untapped', () => {
        const s = makeState({
            battlefield: { player_1: [{ ...mtgCard('cd', 'commercial_district'), counters: { tapped: false } }], player_2: [] },
        });
        const res = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'cd', abilityKey: 'r' });
        expect(res.error).toBeUndefined();
        expect(res.state.counters.floating_mana.player_1).toBe('R');
    });
});
