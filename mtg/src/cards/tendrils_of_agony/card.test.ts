// Per-card oracle test for Tendrils of Agony: "Target player loses 2 life
// and you gain 2 life. Storm." Storm mints one copy per prior spell cast
// this turn (mintSpellCopiesOnStack, actions.ts castTimeRiders); each copy
// independently resolves the drain — life totals must compound.
import { MState, mtgCard, makeState, act } from '../../tests/harness.js';

describe('Tendrils of Agony — drain 2, with Storm', () => {
    it('no prior spells: drains 2 once, no copies', () => {
        let s = makeState({
            floating: { player_1: 'CCBB', player_2: '' },
            hand: { player_1: [mtgCard('tendrils', 'tendrils_of_agony')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'tendrils', targets: ['player_2'] }).state;
        expect(s.fields.stack).toHaveLength(1);
        expect(s.fields.pending_choices.filter(c => c.entityId === 'copy_retarget')).toHaveLength(0);
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.counters.health.player_2).toBe(18);
        expect(s.counters.health.player_1).toBe(22);
    });

    it('storm: one prior spell mints one copy — life totals compound to 2×2', () => {
        let s = makeState({
            floating: { player_1: 'RCCBB', player_2: '' },
            hand: { player_1: [mtgCard('s1', 'shock'), mtgCard('tendrils', 'tendrils_of_agony')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 's1', targets: ['player_2'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // shock resolves: 18
        expect(s.counters.health.player_2).toBe(18);

        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'tendrils', targets: ['player_2'] }).state;
        expect(s.fields.stack).toHaveLength(2); // original + one copy
        const pending = s.fields.pending_choices.filter(c => c.entityId === 'copy_retarget');
        expect(pending).toHaveLength(1);
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: null } }).state; // keep the same target
        for (let i = 0; i < 2; i++) {
            s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
            s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        }
        expect(s.counters.health.player_2).toBe(14); // 18 − 2×2
        expect(s.counters.health.player_1).toBe(24); // 20 + 2×2
    });

    it('rejects a non-player target', () => {
        const s = makeState({
            floating: { player_1: 'CCBB', player_2: '' },
            hand: { player_1: [mtgCard('tendrils', 'tendrils_of_agony')], player_2: [] },
            battlefield: { player_1: [mtgCard('isl', 'island')], player_2: [] },
        });
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'tendrils', targets: ['isl'] }).error).toBeTruthy();
    });
});
