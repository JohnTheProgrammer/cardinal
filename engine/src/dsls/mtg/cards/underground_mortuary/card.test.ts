// Per-card oracle test, co-located with the card def. Factory-built via
// surveilLand('underground_mortuary', ..., ['Swamp', 'Forest']).
// Oracle: Land — Swamp Forest. Enters tapped. Taps for B or G. Surveil 1 on entry.
import { MState, makeState, mtgCard, act, drainStack, currentSubtypes } from '../../tests/harness.js';

describe('Underground Mortuary — tapped Swamp Forest dual, surveil 1 on entry', () => {
    it('has the Swamp and Forest subtypes', () => {
        const s = makeState({ battlefield: { player_1: [{ ...mtgCard('um', 'underground_mortuary'), counters: { tapped: false } }], player_2: [] } });
        const land = s.fields.battlefield.player_1!.find(c => c.id === 'um')!;
        expect(currentSubtypes(s, land).sort()).toEqual(['Forest', 'Swamp']);
    });

    it('enters tapped and surveils 1', () => {
        let s: MState = makeState({
            deck: { player_1: [mtgCard('junk', 'shock'), mtgCard('keep', 'island')], player_2: [] },
            hand: { player_1: [mtgCard('um', 'underground_mortuary')], player_2: [] },
        });
        s = act(s, 'PLAY_LAND', 'player_1', { cardId: 'um' }).state;
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'um')!.counters?.tapped).toBe(true);
        s = drainStack(s);
        expect(s.fields.pending_choices[0]!.entityId).toBe('surveil');
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { toGraveyard: false } }).state;
        expect(s.fields.graveyard.player_1 ?? []).toHaveLength(0);
        expect(s.fields.deck.player_1![0]!.id).toBe('junk'); // kept on top
    });

    it('taps for B or G once untapped', () => {
        const s = makeState({
            battlefield: { player_1: [{ ...mtgCard('um', 'underground_mortuary'), counters: { tapped: false } }], player_2: [] },
        });
        for (const [key, color] of [['b', 'B'], ['g', 'G']] as const) {
            const res = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'um', abilityKey: key });
            expect(res.error).toBeUndefined();
            expect(res.state.counters.floating_mana.player_1).toBe(color);
        }
    });
});
