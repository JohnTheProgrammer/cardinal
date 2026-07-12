// Per-card oracle test: Overgrown Tomb (shockland).
//   "Land — Swamp Forest. ({T}: Add {B} or {G}.) As this land enters, you may
//    pay 2 life. If you don't, it enters tapped."
import { makeState, mtgCard, act, drainStack, currentSubtypes } from '../../tests/harness.js';

describe('Overgrown Tomb', () => {
    it('is BOTH a Swamp and a Forest (fetchable by either basic type) and taps for B or G', () => {
        let s = makeState({ hand: { player_1: [mtgCard('ot', 'overgrown_tomb')], player_2: [] } });
        s = act(s, 'PLAY_LAND', 'player_1', { cardId: 'ot' }).state;
        s = drainStack(s); // the entry trigger posts the shock choice
        expect(s.fields.pending_choices[0]!.entityId).toBe('shockland_entry');
        // Answer the choice first so the land is on the battlefield to inspect subtypes.
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { payLife: true } }).state;
        const land = s.fields.battlefield.player_1!.find(c => c.id === 'ot')!;
        const subtypes = currentSubtypes(s, land);
        expect(subtypes).toContain('Swamp');
        expect(subtypes).toContain('Forest');

        const b = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'ot', abilityKey: 'b' });
        expect(b.error).toBeUndefined();
        expect(b.state.counters.floating_mana.player_1).toBe('B');
    });

    it('paying 2 life enters it UNTAPPED', () => {
        let s = makeState({ hand: { player_1: [mtgCard('ot', 'overgrown_tomb')], player_2: [] }, health: { player_1: 20, player_2: 20 } });
        s = act(s, 'PLAY_LAND', 'player_1', { cardId: 'ot' }).state;
        s = drainStack(s);
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { payLife: true } }).state;
        expect(s.counters.health.player_1).toBe(18); // paid 2 life
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'ot')!.counters?.tapped).toBe(false);
    });

    it('declining to pay life enters it TAPPED, at no life cost', () => {
        let s = makeState({ hand: { player_1: [mtgCard('ot2', 'overgrown_tomb')], player_2: [] }, health: { player_1: 20, player_2: 20 } });
        s = act(s, 'PLAY_LAND', 'player_1', { cardId: 'ot2' }).state;
        s = drainStack(s);
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { payLife: false } }).state;
        expect(s.counters.health.player_1).toBe(20); // no life paid
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'ot2')!.counters?.tapped).toBe(true);
    });
});
