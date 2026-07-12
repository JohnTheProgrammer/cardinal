import { MState, makeState, readyCreature, act } from '../../tests/harness.js';

describe('Talisman of Creativity — U/R mana rock', () => {
    it('taps for {C} with no damage', () => {
        let s: MState = makeState({ battlefield: { player_1: [readyCreature('t1', 'talisman_of_creativity')], player_2: [] } });
        const res = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 't1', abilityKey: 'c' });
        expect(res.error).toBeUndefined();
        s = res.state;
        expect(s.counters.floating_mana.player_1).toBe('C');
        expect(s.counters.health.player_1).toBe(20);
    });

    it('taps for {U} or {R} and deals 1 damage to its controller each time', () => {
        let s: MState = makeState({ battlefield: { player_1: [readyCreature('t1', 'talisman_of_creativity')], player_2: [] } });
        const first = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 't1', abilityKey: 'u' });
        expect(first.error).toBeUndefined();
        expect(first.state.counters.floating_mana.player_1).toBe('U');
        expect(first.state.counters.health.player_1).toBe(19);

        s = makeState({ battlefield: { player_1: [readyCreature('t1', 'talisman_of_creativity')], player_2: [] } });
        const second = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 't1', abilityKey: 'r' });
        expect(second.error).toBeUndefined();
        expect(second.state.counters.floating_mana.player_1).toBe('R');
        expect(second.state.counters.health.player_1).toBe(19);
    });
});
