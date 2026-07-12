// Per-card oracle test, co-located with the card def. Factory-built via
// surveilLand('elegant_parlor', ..., ['Mountain', 'Plains']).
import { MState, makeState, mtgCard, act, drainStack } from '../../tests/harness.js';

describe('Elegant Parlor — tapped Mountain Plains dual, surveil 1 on entry', () => {
    it('enters tapped, taps for R or W, and surveils 1', () => {
        let s: MState = makeState({
            deck: { player_1: [mtgCard('junk', 'shock'), mtgCard('keep', 'island')], player_2: [] },
            hand: { player_1: [mtgCard('ep', 'elegant_parlor')], player_2: [] },
        });
        s = act(s, 'PLAY_LAND', 'player_1', { cardId: 'ep' }).state;
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'ep')!.counters?.tapped).toBe(true);
        s = drainStack(s);
        expect(s.fields.pending_choices[0]!.entityId).toBe('surveil');
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { toGraveyard: false } }).state;
        expect(s.fields.graveyard.player_1 ?? []).toHaveLength(0);
        expect(s.fields.deck.player_1![0]!.id).toBe('junk'); // kept on top
    });

    it('taps for R or W once untapped', () => {
        const s = makeState({
            battlefield: { player_1: [{ ...mtgCard('ep', 'elegant_parlor'), counters: { tapped: false } }], player_2: [] },
        });
        const res = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'ep', abilityKey: 'w' });
        expect(res.error).toBeUndefined();
        expect(res.state.counters.floating_mana.player_1).toBe('W');
    });
});
