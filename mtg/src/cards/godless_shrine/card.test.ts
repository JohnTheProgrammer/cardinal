// Factory-built via shockland('godless_shrine', ..., ['Plains','Swamp']).
// Reference pattern: breeding_pool/card.test.ts.
import { MState, mtgCard, makeState, act, drainStack } from '../../tests/harness.js';

describe('Godless Shrine — Plains Swamp shockland', () => {
    it('paying 2 life enters it untapped; declining enters it tapped', () => {
        let s = makeState({ hand: { player_1: [mtgCard('gs', 'godless_shrine')], player_2: [] } });
        s = act(s, 'PLAY_LAND', 'player_1', { cardId: 'gs' }).state;
        s = drainStack(s);
        expect(s.fields.pending_choices[0]!.entityId).toBe('shockland_entry');
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { payLife: true } }).state;
        expect(s.counters.health.player_1).toBe(18);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'gs')!.counters?.tapped).toBe(false);

        let t = makeState({ hand: { player_1: [mtgCard('gs2', 'godless_shrine')], player_2: [] } });
        t = act(t, 'PLAY_LAND', 'player_1', { cardId: 'gs2' }).state;
        t = drainStack(t);
        t = act(t, 'SUBMIT_CHOICE', 'player_1', { answer: { payLife: false } }).state;
        expect(t.counters.health.player_1).toBe(20);
        expect(t.fields.battlefield.player_1!.find(c => c.id === 'gs2')!.counters?.tapped).toBe(true);
    });

    it('taps for W or B once on the battlefield', () => {
        const s = makeState({ battlefield: { player_1: [{ ...mtgCard('gs', 'godless_shrine'), counters: { tapped: false } }], player_2: [] } });
        const w = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'gs', abilityKey: 'w' });
        expect(w.error).toBeUndefined();
        expect(w.state.counters.floating_mana.player_1).toBe('W');
        const b = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'gs', abilityKey: 'b' });
        expect(b.error).toBeUndefined();
        expect(b.state.counters.floating_mana.player_1).toBe('B');
    });
});
