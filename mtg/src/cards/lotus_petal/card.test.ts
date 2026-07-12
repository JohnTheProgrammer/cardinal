import { makeState, mtgCard, act } from '../../tests/harness.js';

describe('Lotus Petal — sacrifice for one mana of any color, no tap requirement gate', () => {
    it('adds one mana of the chosen color and sacrifices itself', () => {
        let s = makeState({
            battlefield: { player_1: [{ ...mtgCard('petal', 'lotus_petal'), counters: { tapped: false } }], player_2: [] },
        });
        const res = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'petal', abilityKey: 'r' });
        expect(res.error).toBeUndefined();
        s = res.state;
        expect(s.counters.floating_mana.player_1).toBe('R');
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'petal')).toBe(false); // sacrificed
    });

    it('cannot be activated twice (it is gone after the first activation)', () => {
        let s = makeState({
            battlefield: { player_1: [{ ...mtgCard('petal', 'lotus_petal'), counters: { tapped: false } }], player_2: [] },
        });
        s = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'petal', abilityKey: 'u' }).state;
        expect(act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'petal', abilityKey: 'u' }).error).toBeDefined();
    });
});
