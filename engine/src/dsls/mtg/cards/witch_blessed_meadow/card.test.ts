// Per-card oracle test for Witch-Blessed Meadow — "As this land enters, you
// may pay 3 life. If you don't, it enters tapped. {T}: Add {W}." (the shocK-
// style entry choice, but the toll is 3 life, not 2.)
import { mtgCard, makeState, act, drainStack } from '../../tests/harness.js';

describe('Witch-Blessed Meadow — pay 3 life or enter tapped, taps for W', () => {
    it('paying 3 life enters it untapped; declining enters it tapped', () => {
        let s = makeState({ hand: { player_1: [mtgCard('m', 'witch_blessed_meadow')], player_2: [] } });
        s = act(s, 'PLAY_LAND', 'player_1', { cardId: 'm' }).state;
        s = drainStack(s); // the ETB trigger resolves off the stack before posting its choice
        expect(s.fields.pending_choices[0]!.entityId).toBe('shockland_entry');
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { payLife: true } }).state;
        expect(s.counters.health.player_1).toBe(17); // paid 3, not 2
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'm')!.counters?.tapped).toBe(false);

        let t = makeState({ hand: { player_1: [mtgCard('m2', 'witch_blessed_meadow')], player_2: [] } });
        t = act(t, 'PLAY_LAND', 'player_1', { cardId: 'm2' }).state;
        t = drainStack(t);
        t = act(t, 'SUBMIT_CHOICE', 'player_1', { answer: { payLife: false } }).state;
        expect(t.counters.health.player_1).toBe(20);
        expect(t.fields.battlefield.player_1!.find(c => c.id === 'm2')!.counters?.tapped).toBe(true);
    });

    it('taps for {W} once on the battlefield', () => {
        const s = makeState({ battlefield: { player_1: [{ ...mtgCard('m', 'witch_blessed_meadow'), counters: { tapped: false } }], player_2: [] } });
        const w = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'm', abilityKey: 'w' });
        expect(w.error).toBeUndefined();
        expect(w.state.counters.floating_mana.player_1).toBe('W');
    });
});
