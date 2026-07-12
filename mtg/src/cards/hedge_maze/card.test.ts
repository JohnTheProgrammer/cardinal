// Factory-built via surveilLand('hedge_maze', ..., ['Forest','Island']).
// Reference pattern: commercial_district/card.test.ts.
import { MState, makeState, mtgCard, act, drainStack } from '../../tests/harness.js';

describe('Hedge Maze — tapped Forest Island dual, surveil 1 on entry', () => {
    it('enters tapped, taps for G or U, and surveils 1', () => {
        let s: MState = makeState({
            deck: { player_1: [mtgCard('junk', 'shock'), mtgCard('keep', 'island')], player_2: [] },
            hand: { player_1: [mtgCard('hm', 'hedge_maze')], player_2: [] },
        });
        s = act(s, 'PLAY_LAND', 'player_1', { cardId: 'hm' }).state;
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'hm')!.counters?.tapped).toBe(true);
        s = drainStack(s); // the ETB surveil trigger resolves off the stack
        expect(s.fields.pending_choices[0]!.entityId).toBe('surveil');
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { toGraveyard: true } }).state;
        expect(s.fields.graveyard.player_1!.map(c => c.id)).toEqual(['junk']);
        expect(s.fields.deck.player_1![0]!.id).toBe('keep');
    });

    it('taps for G or U once untapped', () => {
        const s = makeState({
            battlefield: { player_1: [{ ...mtgCard('hm', 'hedge_maze'), counters: { tapped: false } }], player_2: [] },
        });
        const g = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'hm', abilityKey: 'g' });
        expect(g.error).toBeUndefined();
        expect(g.state.counters.floating_mana.player_1).toBe('G');
    });
});
