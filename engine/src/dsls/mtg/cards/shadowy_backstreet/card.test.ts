// Factory-built via surveilLand('shadowy_backstreet', ..., ['Plains','Swamp']).
// Reference pattern: hedge_maze/card.test.ts.
import { makeState, mtgCard, act, drainStack } from '../../tests/harness.js';

describe('Shadowy Backstreet — tapped Plains Swamp dual, surveil 1 on entry', () => {
    it('enters tapped, taps for W or B, and surveils 1', () => {
        let s = makeState({
            deck: { player_1: [mtgCard('junk', 'shock'), mtgCard('keep', 'island')], player_2: [] },
            hand: { player_1: [mtgCard('sb', 'shadowy_backstreet')], player_2: [] },
        });
        s = act(s, 'PLAY_LAND', 'player_1', { cardId: 'sb' }).state;
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'sb')!.counters?.tapped).toBe(true);
        s = drainStack(s); // the ETB surveil trigger resolves off the stack
        expect(s.fields.pending_choices[0]!.entityId).toBe('surveil');
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { toGraveyard: true } }).state;
        expect(s.fields.graveyard.player_1!.map(c => c.id)).toEqual(['junk']);
        expect(s.fields.deck.player_1![0]!.id).toBe('keep');
    });

    it('taps for W or B once untapped', () => {
        const s = makeState({
            battlefield: { player_1: [{ ...mtgCard('sb', 'shadowy_backstreet'), counters: { tapped: false } }], player_2: [] },
        });
        const w = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'sb', abilityKey: 'w' });
        expect(w.error).toBeUndefined();
        expect(w.state.counters.floating_mana.player_1).toBe('W');

        const b = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'sb', abilityKey: 'b' });
        expect(b.error).toBeUndefined();
        expect(b.state.counters.floating_mana.player_1).toBe('B');
    });
});
