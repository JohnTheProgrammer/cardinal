import { MState, makeState, readyCreature, act } from '../../tests/harness.js';

describe('Talisman of Conviction — R/W mana rock', () => {
    it('taps for {C} with no damage', () => {
        let s: MState = makeState({ battlefield: { player_1: [readyCreature('tc', 'talisman_of_conviction')], player_2: [] } });
        const res = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'tc', abilityKey: 'c' });
        expect(res.error).toBeUndefined();
        s = res.state;
        expect(s.counters.floating_mana.player_1).toBe('C');
        expect(s.counters.health.player_1).toBe(20);
    });

    it('taps for {R} or {W} and deals 1 damage to its controller each time', () => {
        let s: MState = makeState({ battlefield: { player_1: [readyCreature('tc', 'talisman_of_conviction')], player_2: [] } });
        const red = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'tc', abilityKey: 'r' });
        expect(red.error).toBeUndefined();
        expect(red.state.counters.floating_mana.player_1).toBe('R');
        expect(red.state.counters.health.player_1).toBe(19);

        s = makeState({ battlefield: { player_1: [readyCreature('tc', 'talisman_of_conviction')], player_2: [] } });
        const white = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'tc', abilityKey: 'w' });
        expect(white.error).toBeUndefined();
        expect(white.state.counters.floating_mana.player_1).toBe('W');
        expect(white.state.counters.health.player_1).toBe(19);
    });
});
