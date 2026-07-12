// Per-card oracle test, co-located with the card def.
import { makeState, mtgCard, act, currentTypes, currentSubtypes } from '../../tests/harness.js';

describe('Plains — basic land, {T}: Add {W}', () => {
    it('is a Basic Land — Plains that taps for exactly {W}, even freshly played (lands ignore summoning sickness)', () => {
        let s = makeState({ hand: { player_1: [mtgCard('pl', 'plains')], player_2: [] } });
        const play = act(s, 'PLAY_LAND', 'player_1', { cardId: 'pl' });
        expect(play.error).toBeUndefined();
        s = play.state;
        const land = s.fields.battlefield.player_1!.find(c => c.id === 'pl')!;
        expect(currentTypes(s, land)).toEqual(['land']);
        expect(currentSubtypes(s, land)).toEqual(['Plains']);
        const tap = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'pl' });
        expect(tap.error).toBeUndefined();
        s = tap.state;
        expect(s.counters.floating_mana.player_1).toBe('W');
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'pl')!.counters?.tapped).toBe(true);
    });

    it('only one land per turn — a second Plains in hand cannot also be played', () => {
        let s = makeState({ hand: { player_1: [mtgCard('a', 'plains'), mtgCard('b', 'plains')], player_2: [] } });
        s = act(s, 'PLAY_LAND', 'player_1', { cardId: 'a' }).state;
        expect(act(s, 'PLAY_LAND', 'player_1', { cardId: 'b' }).error).toBeDefined();
    });
});
