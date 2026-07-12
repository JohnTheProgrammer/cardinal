// Per-card oracle test, co-located with the card def.
import { makeState, mtgCard, readyCreature, act } from '../../tests/harness.js';

describe('Delighted Halfling — {T}: Add {C}; {T}: Add any color restricted to a legendary spell (uncounterable)', () => {
    it('taps for colorless', () => {
        const s = makeState({
            battlefield: { player_1: [readyCreature('half', 'delighted_halfling')], player_2: [] },
        });
        const res = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'half', abilityKey: 'colorless' });
        expect(res.error).toBeUndefined();
        expect(res.state.counters.floating_mana.player_1).toBe('C');
    });

    it('its restricted mana casts a legendary spell and makes it uncounterable', () => {
        let s = makeState({
            hand: { player_1: [mtgCard('bob', 'dark_confidant')], player_2: [] }, // nonlegendary control
            battlefield: { player_1: [readyCreature('half', 'delighted_halfling')], player_2: [] },
        });
        s = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'half', abilityKey: 'legendary_b' }).state;
        expect(s.counters.floating_mana_legendary.player_1).toBe('B');
        // Casting the NONLEGENDARY Dark Confidant with only restricted mana available is illegal.
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'bob' }).error).toContain('not enough mana');
    });

    it('the restricted mana pool is separate from the general pool', () => {
        let s = makeState({
            battlefield: { player_1: [readyCreature('half', 'delighted_halfling')], player_2: [] },
        });
        s = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'half', abilityKey: 'legendary_w' }).state;
        expect(s.counters.floating_mana.player_1).toBe(''); // general pool untouched
        expect(s.counters.floating_mana_legendary.player_1).toBe('W');
    });
});
