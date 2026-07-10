import { MState, mtgCard, makeState, act } from '../../tests/harness.js';

describe('Bleachbone Verge — {T}: Add {B}; {T}: Add {W} only with a Plains or Swamp', () => {
    it('always taps for {B}', () => {
        const s = makeState({ battlefield: { player_1: [{ ...mtgCard('verge', 'bleachbone_verge'), counters: { tapped: false } }], player_2: [] } });
        const res = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'verge', abilityKey: 'b' });
        expect(res.error).toBeUndefined();
        expect(res.state.counters.floating_mana.player_1).toBe('B');
    });

    it('{W} is locked out without a Plains or Swamp, and unlocks with one', () => {
        const s = makeState({ battlefield: { player_1: [{ ...mtgCard('verge', 'bleachbone_verge'), counters: { tapped: false } }], player_2: [] } });
        expect(act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'verge', abilityKey: 'w' }).error)
            .toContain('activate only if');

        const t = makeState({
            battlefield: { player_1: [
                { ...mtgCard('verge', 'bleachbone_verge'), counters: { tapped: false } },
                { ...mtgCard('pl', 'plains'), counters: { tapped: true } },
            ], player_2: [] },
        });
        const res = act(t, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'verge', abilityKey: 'w' });
        expect(res.error).toBeUndefined();
        expect(res.state.counters.floating_mana.player_1).toBe('W');
    });
});
