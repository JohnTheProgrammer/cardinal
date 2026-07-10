import { MState, mtgCard, makeState, act, drainStack } from '../../tests/harness.js';

describe('Blood Crypt — Swamp Mountain shockland', () => {
    it('paying 2 life enters it untapped; declining enters it tapped', () => {
        let s = makeState({ hand: { player_1: [mtgCard('bcr', 'blood_crypt')], player_2: [] } });
        s = act(s, 'PLAY_LAND', 'player_1', { cardId: 'bcr' }).state;
        s = drainStack(s); // the shock ETB trigger resolves off the stack (CR 603.3) before posting its choice
        expect(s.fields.pending_choices[0]!.entityId).toBe('shockland_entry');
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { payLife: true } }).state;
        expect(s.counters.health.player_1).toBe(18);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'bcr')!.counters?.tapped).toBe(false);

        let t = makeState({ hand: { player_1: [mtgCard('bcr2', 'blood_crypt')], player_2: [] } });
        t = act(t, 'PLAY_LAND', 'player_1', { cardId: 'bcr2' }).state;
        t = drainStack(t);
        t = act(t, 'SUBMIT_CHOICE', 'player_1', { answer: { payLife: false } }).state;
        expect(t.counters.health.player_1).toBe(20);
        expect(t.fields.battlefield.player_1!.find(c => c.id === 'bcr2')!.counters?.tapped).toBe(true);
    });

    it('taps for B or R once on the battlefield', () => {
        const s = makeState({ battlefield: { player_1: [{ ...mtgCard('bcr', 'blood_crypt'), counters: { tapped: false } }], player_2: [] } });
        const b = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'bcr', abilityKey: 'b' });
        expect(b.error).toBeUndefined();
        expect(b.state.counters.floating_mana.player_1).toBe('B');
        const r = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'bcr', abilityKey: 'r' });
        expect(r.error).toBeUndefined();
        expect(r.state.counters.floating_mana.player_1).toBe('R');
    });
});
