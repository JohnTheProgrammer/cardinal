// Per-card oracle test for Watery Grave — an Island Swamp shockland: "As this
// land enters, you may pay 2 life. If you don't, it enters tapped. ({T}: Add
// {U} or {B}.)"
import { mtgCard, makeState, act, drainStack } from '../../tests/harness.js';

describe('Watery Grave — Island Swamp shockland', () => {
    it('paying 2 life enters it untapped; declining enters it tapped', () => {
        let s = makeState({ hand: { player_1: [mtgCard('wg', 'watery_grave')], player_2: [] } });
        s = act(s, 'PLAY_LAND', 'player_1', { cardId: 'wg' }).state;
        s = drainStack(s); // the shock ETB trigger resolves off the stack before posting its choice
        expect(s.fields.pending_choices[0]!.entityId).toBe('shockland_entry');
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { payLife: true } }).state;
        expect(s.counters.health.player_1).toBe(18);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'wg')!.counters?.tapped).toBe(false);

        let t = makeState({ hand: { player_1: [mtgCard('wg2', 'watery_grave')], player_2: [] } });
        t = act(t, 'PLAY_LAND', 'player_1', { cardId: 'wg2' }).state;
        t = drainStack(t);
        t = act(t, 'SUBMIT_CHOICE', 'player_1', { answer: { payLife: false } }).state;
        expect(t.counters.health.player_1).toBe(20);
        expect(t.fields.battlefield.player_1!.find(c => c.id === 'wg2')!.counters?.tapped).toBe(true);
    });

    it('taps for U or B once on the battlefield', () => {
        const s = makeState({ battlefield: { player_1: [{ ...mtgCard('wg', 'watery_grave'), counters: { tapped: false } }], player_2: [] } });
        const u = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'wg', abilityKey: 'u' });
        expect(u.error).toBeUndefined();
        expect(u.state.counters.floating_mana.player_1).toBe('U');
        const b = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'wg', abilityKey: 'b' });
        expect(b.error).toBeUndefined();
        expect(b.state.counters.floating_mana.player_1).toBe('B');
    });
});
