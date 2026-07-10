import { MState, mtgCard, makeState, act, drainStack } from '../../tests/harness.js';

describe('Breeding Pool — Forest Island shockland', () => {
    it('paying 2 life enters it untapped; declining enters it tapped', () => {
        let s = makeState({ hand: { player_1: [mtgCard('bp', 'breeding_pool')], player_2: [] } });
        s = act(s, 'PLAY_LAND', 'player_1', { cardId: 'bp' }).state;
        s = drainStack(s);
        expect(s.fields.pending_choices[0]!.entityId).toBe('shockland_entry');
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { payLife: true } }).state;
        expect(s.counters.health.player_1).toBe(18);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'bp')!.counters?.tapped).toBe(false);

        let t = makeState({ hand: { player_1: [mtgCard('bp2', 'breeding_pool')], player_2: [] } });
        t = act(t, 'PLAY_LAND', 'player_1', { cardId: 'bp2' }).state;
        t = drainStack(t);
        t = act(t, 'SUBMIT_CHOICE', 'player_1', { answer: { payLife: false } }).state;
        expect(t.counters.health.player_1).toBe(20);
        expect(t.fields.battlefield.player_1!.find(c => c.id === 'bp2')!.counters?.tapped).toBe(true);
    });

    it('taps for G or U once on the battlefield', () => {
        const s = makeState({ battlefield: { player_1: [{ ...mtgCard('bp', 'breeding_pool'), counters: { tapped: false } }], player_2: [] } });
        const g = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'bp', abilityKey: 'g' });
        expect(g.error).toBeUndefined();
        expect(g.state.counters.floating_mana.player_1).toBe('G');
        const u = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'bp', abilityKey: 'u' });
        expect(u.error).toBeUndefined();
        expect(u.state.counters.floating_mana.player_1).toBe('U');
    });
});
