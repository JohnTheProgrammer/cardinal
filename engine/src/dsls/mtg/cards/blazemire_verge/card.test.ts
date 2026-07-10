import { MState, mtgCard, makeState, act } from '../../tests/harness.js';

describe('Blazemire Verge — {T}: Add {B}; {T}: Add {R} only with a Swamp or Mountain', () => {
    it('always taps for {B}', () => {
        const s = makeState({ battlefield: { player_1: [{ ...mtgCard('verge', 'blazemire_verge'), counters: { tapped: false } }], player_2: [] } });
        const res = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'verge', abilityKey: 'b' });
        expect(res.error).toBeUndefined();
        expect(res.state.counters.floating_mana.player_1).toBe('B');
    });

    it('{R} is locked out without a Swamp or Mountain, and unlocks with one', () => {
        const s = makeState({ battlefield: { player_1: [{ ...mtgCard('verge', 'blazemire_verge'), counters: { tapped: false } }], player_2: [] } });
        expect(act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'verge', abilityKey: 'r' }).error)
            .toContain('activate only if');

        const t = makeState({
            battlefield: { player_1: [
                { ...mtgCard('verge', 'blazemire_verge'), counters: { tapped: false } },
                { ...mtgCard('mtn', 'mountain'), counters: { tapped: true } },
            ], player_2: [] },
        });
        const res = act(t, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'verge', abilityKey: 'r' });
        expect(res.error).toBeUndefined();
        expect(res.state.counters.floating_mana.player_1).toBe('R');
    });
});
