// Per-card oracle test. Sacred Foundry: "({T}: Add {R} or {W}.) As this land
// enters, you may pay 2 life. If you don't, it enters tapped." (shockland).
import { MState, makeState, mtgCard, act, drainStack, currentSubtypes } from '../../tests/harness.js';

describe('Sacred Foundry — Mountain Plains shockland', () => {
    it('enters tapped when you decline to pay 2 life', () => {
        let s: MState = makeState({ health: { player_1: 20, player_2: 20 }, hand: { player_1: [mtgCard('sf', 'sacred_foundry')] } });
        const r = act(s, 'PLAY_LAND', 'player_1', { cardId: 'sf' });
        expect(r.error).toBeUndefined();
        s = r.state;
        s = drainStack(s); // the shockland entry trigger resolves off the stack (CR 603.3)
        const pc = s.fields.pending_choices[0];
        expect(pc?.entityId).toBe('shockland_entry');
        const answer = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { payLife: false } });
        expect(answer.error).toBeUndefined();
        s = answer.state;
        expect(s.counters.health.player_1).toBe(20); // no life paid
        const land = s.fields.battlefield.player_1!.find(c => c.id === 'sf')!;
        expect(land.counters?.tapped).toBe(true);
        expect(currentSubtypes(s, land)).toEqual(['Mountain', 'Plains']);
    });

    it('enters untapped and taps for R or W when you pay 2 life', () => {
        let s: MState = makeState({ health: { player_1: 20, player_2: 20 }, hand: { player_1: [mtgCard('sf', 'sacred_foundry')] } });
        s = act(s, 'PLAY_LAND', 'player_1', { cardId: 'sf' }).state;
        s = drainStack(s);
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { payLife: true } }).state;
        expect(s.counters.health.player_1).toBe(18); // paid 2 life
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'sf')!.counters?.tapped).toBe(false);

        const r = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'sf', abilityKey: 'r' });
        expect(r.error).toBeUndefined();
        expect(r.state.counters.floating_mana.player_1).toBe('R');
    });
});
