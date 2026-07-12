// Per-card oracle test. Savannah is a `dualLand(['Forest','Plains'])` — a
// plain untapped dual with the Forest and Plains subtypes and G/W mana
// abilities, no as-enters cost/restriction of its own.
import { MState, makeState, mtgCard, act, currentSubtypes, currentTypes } from '../../tests/harness.js';

describe('Savannah — untapped Forest Plains dual, {T}: Add G or W', () => {
    it('enters untapped, carries both basic land subtypes, and taps for G or W', () => {
        let s: MState = makeState({ hand: { player_1: [mtgCard('sv', 'savannah')] } });
        const r = act(s, 'PLAY_LAND', 'player_1', { cardId: 'sv' });
        expect(r.error).toBeUndefined();
        s = r.state;
        const land = s.fields.battlefield.player_1!.find(c => c.id === 'sv')!;
        expect(land.counters?.tapped).toBe(false); // no shockland-style entry cost
        expect(currentTypes(s, land)).toEqual(['land']);
        expect(currentSubtypes(s, land)).toEqual(['Forest', 'Plains']);

        const g = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'sv', abilityKey: 'g' });
        expect(g.error).toBeUndefined();
        expect(g.state.counters.floating_mana.player_1).toBe('G');
    });

    it('taps for W on the other ability key', () => {
        let s: MState = makeState({ hand: { player_1: [mtgCard('sv', 'savannah')] } });
        s = act(s, 'PLAY_LAND', 'player_1', { cardId: 'sv' }).state;
        const w = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'sv', abilityKey: 'w' });
        expect(w.error).toBeUndefined();
        expect(w.state.counters.floating_mana.player_1).toBe('W');
    });
});
