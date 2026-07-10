import { makeState, mtgCard, act } from '../../tests/harness.js';

describe('Llanowar Elves — 1/1, {T}: Add {G}', () => {
    it('is a 1/1 Elf Druid for {G}', () => {
        const def = mtgCard('elf', 'llanowar_elves');
        expect(def.manaCost).toBe('G');
    });

    it('taps for G when not summoning sick', () => {
        const s = makeState({
            battlefield: { player_1: [{ ...mtgCard('elf', 'llanowar_elves'), counters: { tapped: false, summoningSickness: false } }], player_2: [] },
        });
        const res = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'elf' });
        expect(res.error).toBeUndefined();
        expect(res.state.counters.floating_mana.player_1).toBe('G');
    });

    it('cannot tap for mana while summoning sick', () => {
        const s = makeState({
            battlefield: { player_1: [{ ...mtgCard('elf', 'llanowar_elves'), counters: { tapped: false, summoningSickness: true } }], player_2: [] },
        });
        expect(act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'elf' }).error).toMatch(/summoning sickness/i);
    });
});
