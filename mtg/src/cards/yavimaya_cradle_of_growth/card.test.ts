// Per-card oracle test for Yavimaya, Cradle of Growth — "Each land is a Forest
// in addition to its other land types." A live aura-style static (registered
// on entry), so Yavimaya is PLAYED in through the real path; every land then
// gains the Forest subtype and its intrinsic {G} mana ability.
import { mtgCard, makeState, act, currentSubtypes } from '../../tests/harness.js';

describe('Yavimaya, Cradle of Growth — every land becomes a Forest', () => {
    it('grants Forest to other lands and to itself, so each can tap for {G}', () => {
        let s = makeState({
            hand: { player_1: [mtgCard('yav', 'yavimaya_cradle_of_growth')], player_2: [] },
            battlefield: { player_1: [{ ...mtgCard('isl', 'island'), counters: { tapped: false } }], player_2: [] },
        });
        s = act(s, 'PLAY_LAND', 'player_1', { cardId: 'yav' }).state;

        const isl = s.fields.battlefield.player_1!.find(c => c.id === 'isl')!;
        const yav = s.fields.battlefield.player_1!.find(c => c.id === 'yav')!;
        expect(currentSubtypes(s, isl)).toContain('Forest');
        expect(currentSubtypes(s, yav)).toContain('Forest');

        // The Island can now produce {G} via its granted Forest type (intrinsic mana).
        const g = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'isl', abilityKey: 'basic_g' });
        expect(g.error).toBeUndefined();
        expect(g.state.counters.floating_mana.player_1).toBe('G');
        // …and Yavimaya itself taps for {G}.
        const g2 = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'yav', abilityKey: 'basic_g' });
        expect(g2.error).toBeUndefined();
        expect(g2.state.counters.floating_mana.player_1).toBe('G');
    });
});
