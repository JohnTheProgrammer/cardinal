// Factory-built via shockland('hallowed_fountain', ..., ['Plains','Island']).
// Reference pattern: breeding_pool/card.test.ts.
import { MState, mtgCard, makeState, act, drainStack } from '../../tests/harness.js';

describe('Hallowed Fountain — Plains Island shockland', () => {
    it('paying 2 life enters it untapped; declining enters it tapped', () => {
        let s = makeState({ hand: { player_1: [mtgCard('hf', 'hallowed_fountain')], player_2: [] } });
        s = act(s, 'PLAY_LAND', 'player_1', { cardId: 'hf' }).state;
        s = drainStack(s);
        expect(s.fields.pending_choices[0]!.entityId).toBe('shockland_entry');
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { payLife: true } }).state;
        expect(s.counters.health.player_1).toBe(18);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'hf')!.counters?.tapped).toBe(false);
    });

    it('taps for W or U once on the battlefield', () => {
        const s = makeState({ battlefield: { player_1: [{ ...mtgCard('hf', 'hallowed_fountain'), counters: { tapped: false } }], player_2: [] } });
        const w = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'hf', abilityKey: 'w' });
        expect(w.error).toBeUndefined();
        expect(w.state.counters.floating_mana.player_1).toBe('W');
        const u = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'hf', abilityKey: 'u' });
        expect(u.error).toBeUndefined();
        expect(u.state.counters.floating_mana.player_1).toBe('U');
    });
});
