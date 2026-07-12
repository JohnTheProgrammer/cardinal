// Per-card oracle test. Scrubland is a `dualLand(['Plains','Swamp'])` — an
// untapped dual carrying both basic land subtypes, W/B mana abilities.
import { MState, makeState, mtgCard, act, currentSubtypes, currentTypes } from '../../tests/harness.js';

describe('Scrubland — untapped Plains Swamp dual, {T}: Add W or B', () => {
    it('enters untapped, carries both basic land subtypes, and taps for W or B', () => {
        let s: MState = makeState({ hand: { player_1: [mtgCard('sc', 'scrubland')] } });
        const r = act(s, 'PLAY_LAND', 'player_1', { cardId: 'sc' });
        expect(r.error).toBeUndefined();
        s = r.state;
        const land = s.fields.battlefield.player_1!.find(c => c.id === 'sc')!;
        expect(land.counters?.tapped).toBe(false);
        expect(currentTypes(s, land)).toEqual(['land']);
        expect(currentSubtypes(s, land)).toEqual(['Plains', 'Swamp']);

        const w = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'sc', abilityKey: 'w' });
        expect(w.error).toBeUndefined();
        expect(w.state.counters.floating_mana.player_1).toBe('W');
    });

    it('taps for B on the other ability key', () => {
        let s: MState = makeState({ hand: { player_1: [mtgCard('sc', 'scrubland')] } });
        s = act(s, 'PLAY_LAND', 'player_1', { cardId: 'sc' }).state;
        const b = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'sc', abilityKey: 'b' });
        expect(b.error).toBeUndefined();
        expect(b.state.counters.floating_mana.player_1).toBe('B');
    });
});
