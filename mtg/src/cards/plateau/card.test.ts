// Per-card oracle test, co-located with the card def.
import { makeState, mtgCard, act, currentTypes, currentSubtypes } from '../../tests/harness.js';

describe('Plateau — Land — Mountain Plains, {T}: Add {R} or {W}', () => {
    it('is a NONBASIC dual (no Basic supertype) carrying both basic land types', () => {
        const s = makeState({ battlefield: { player_1: [{ ...mtgCard('pt', 'plateau'), counters: {} }], player_2: [] } });
        const land = s.fields.battlefield.player_1!.find(c => c.id === 'pt')!;
        expect(currentTypes(s, land)).toEqual(['land']);
        expect([...currentSubtypes(s, land)].sort()).toEqual(['Mountain', 'Plains']);
    });

    it('taps for EITHER {R} or {W} — controller chooses via abilityKey', () => {
        let s = makeState({ battlefield: { player_1: [{ ...mtgCard('a', 'plateau'), counters: {} }, { ...mtgCard('b', 'plateau'), counters: {} }], player_2: [] } });
        const red = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'a', abilityKey: 'r' });
        expect(red.error).toBeUndefined();
        s = red.state;
        expect(s.counters.floating_mana.player_1).toBe('R');
        const white = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'b', abilityKey: 'w' });
        expect(white.error).toBeUndefined();
        s = white.state;
        expect(s.counters.floating_mana.player_1!.split('').sort().join('')).toBe('RW');
        // No third color is legal off a Plateau.
        expect(act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'a', abilityKey: 'u' }).error).toBeDefined();
    });
});
