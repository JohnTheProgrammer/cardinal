// Per-card oracle test, co-located with the card def.
// Oracle: Island Mountain, enters tapped, taps for U or R, "When this land
// enters, surveil 1." Built from the shared surveilLand factory.
import { makeState, mtgCard, act, drainStack } from '../../tests/harness.js';

describe('Thundering Falls — Island Mountain, enters tapped, taps for U/R, surveil 1', () => {
    it('enters tapped and taps for U or R once untapped', () => {
        let s = makeState({
            hand: { player_1: [mtgCard('tf', 'thundering_falls')], player_2: [] },
            deck: { player_1: [], player_2: [] }, // empty deck -> the surveil trigger no-ops (nothing to look at)
        });
        s = act(s, 'PLAY_LAND', 'player_1', { cardId: 'tf' }).state;
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'tf')!.counters?.tapped).toBe(true);
        s = drainStack(s); // no surveil choice posted (empty library) — should drain harmlessly

        // Force untapped to probe the mana abilities.
        s = { ...s, fields: { ...s.fields, battlefield: { ...s.fields.battlefield,
            player_1: s.fields.battlefield.player_1!.map(c => c.id === 'tf' ? { ...c, counters: { ...c.counters, tapped: false } } : c) } } };
        for (const [key, color] of [['u', 'U'], ['r', 'R']] as const) {
            const res = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'tf', abilityKey: key });
            expect(res.error).toBeUndefined();
            expect(res.state.counters.floating_mana.player_1).toBe(color);
        }
    });

    it('surveil 1: may put the revealed top card into the graveyard', () => {
        let s = makeState({
            hand: { player_1: [mtgCard('tf', 'thundering_falls')], player_2: [] },
            deck: { player_1: [mtgCard('top', 'island')], player_2: [] },
        });
        s = act(s, 'PLAY_LAND', 'player_1', { cardId: 'tf' }).state;
        s = drainStack(s, (t, pc) => pc.entityId === 'surveil'
            ? act(t, 'SUBMIT_CHOICE', 'player_1', { answer: { toGraveyard: true } }).state : null);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'top')).toBe(true);
        expect(s.fields.deck.player_1 ?? []).toHaveLength(0);
    });

    it('surveil 1: may instead leave the card on top', () => {
        let s = makeState({
            hand: { player_1: [mtgCard('tf', 'thundering_falls')], player_2: [] },
            deck: { player_1: [mtgCard('top', 'island')], player_2: [] },
        });
        s = act(s, 'PLAY_LAND', 'player_1', { cardId: 'tf' }).state;
        s = drainStack(s, (t, pc) => pc.entityId === 'surveil'
            ? act(t, 'SUBMIT_CHOICE', 'player_1', { answer: { toGraveyard: false } }).state : null);
        expect(s.fields.deck.player_1!.map(c => c.id)).toEqual(['top']);
        expect(s.fields.graveyard.player_1 ?? []).toHaveLength(0);
    });
});
