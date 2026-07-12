// Per-card oracle test, co-located with the card def. Factory-built via
// surveilLand('undercity_sewers', ..., ['Island', 'Swamp']).
// Oracle: Land — Island Swamp. Enters tapped. Taps for U or B. Surveil 1 on entry.
import { MState, makeState, mtgCard, act, drainStack, currentSubtypes } from '../../tests/harness.js';

describe('Undercity Sewers — tapped Island Swamp dual, surveil 1 on entry', () => {
    it('has the Island and Swamp subtypes', () => {
        const s = makeState({ battlefield: { player_1: [{ ...mtgCard('us', 'undercity_sewers'), counters: { tapped: false } }], player_2: [] } });
        const land = s.fields.battlefield.player_1!.find(c => c.id === 'us')!;
        expect(currentSubtypes(s, land).sort()).toEqual(['Island', 'Swamp']);
    });

    it('enters tapped and surveils 1', () => {
        let s: MState = makeState({
            deck: { player_1: [mtgCard('junk', 'shock'), mtgCard('keep', 'island')], player_2: [] },
            hand: { player_1: [mtgCard('us', 'undercity_sewers')], player_2: [] },
        });
        s = act(s, 'PLAY_LAND', 'player_1', { cardId: 'us' }).state;
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'us')!.counters?.tapped).toBe(true);
        s = drainStack(s);
        expect(s.fields.pending_choices[0]!.entityId).toBe('surveil');
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { toGraveyard: true } }).state;
        expect(s.fields.graveyard.player_1!.map(c => c.id)).toEqual(['junk']);
        expect(s.fields.deck.player_1![0]!.id).toBe('keep'); // top card now the next one
    });

    it('taps for U or B once untapped', () => {
        const s = makeState({
            battlefield: { player_1: [{ ...mtgCard('us', 'undercity_sewers'), counters: { tapped: false } }], player_2: [] },
        });
        for (const [key, color] of [['u', 'U'], ['b', 'B']] as const) {
            const res = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'us', abilityKey: key });
            expect(res.error).toBeUndefined();
            expect(res.state.counters.floating_mana.player_1).toBe(color);
        }
    });
});
