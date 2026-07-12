// Per-card oracle test, co-located with the card def.
// Oracle: {X}{W}{W} Instant — "Put target nonland permanent into its owner's
// library just beneath the top X cards of that library."
import { mtgCard, makeState, readyCreature, act } from '../../tests/harness.js';

describe('Unexpectedly Absent', () => {
    it('puts the target creature into its library beneath the top X cards', () => {
        const s = makeState({
            floating: { player_1: 'CCWW', player_2: '' }, // X=2, {W}{W}
            hand: { player_1: [mtgCard('ua', 'unexpectedly_absent')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('bear', 'elvish_mystic')] },
            deck: { player_2: [mtgCard('d1', 'island'), mtgCard('d2', 'island'), mtgCard('d3', 'island')], player_1: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'ua', x: 2, targets: ['bear'] });
        expect(cast.error).toBeUndefined();
        let t = act(cast.state, 'EXCHANGE_PRIORITY', 'player_1').state;
        t = act(t, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves
        expect(t.fields.battlefield.player_2!.some(c => c.id === 'bear')).toBe(false);
        const deckIds = t.fields.deck.player_2!.map(c => c.id);
        expect(deckIds.slice(0, 2)).toEqual(['d1', 'd2']); // two cards remain ABOVE it
        expect(deckIds[2]).toBe('bear'); // just beneath them
    });

    it('X=0 puts it right on top of the library', () => {
        const s = makeState({
            floating: { player_1: 'WW', player_2: '' }, // X=0
            hand: { player_1: [mtgCard('ua', 'unexpectedly_absent')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('bear', 'elvish_mystic')] },
            deck: { player_2: [mtgCard('d1', 'island')], player_1: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'ua', x: 0, targets: ['bear'] });
        expect(cast.error).toBeUndefined();
        let t = act(cast.state, 'EXCHANGE_PRIORITY', 'player_1').state;
        t = act(t, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(t.fields.deck.player_2!.map(c => c.id)).toEqual(['bear', 'd1']);
    });

    it('rejects targeting a land', () => {
        const s = makeState({
            floating: { player_1: 'WW', player_2: '' },
            hand: { player_1: [mtgCard('ua', 'unexpectedly_absent')], player_2: [] },
            battlefield: { player_1: [{ ...mtgCard('isl', 'island'), counters: { tapped: false } }], player_2: [] },
        });
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'ua', x: 0, targets: ['isl'] }).error).toBeDefined();
    });
});
