// Per-card oracle test, co-located with the card def.
// Oracle: {1}{W}{B} Sorcery — "Destroy target permanent."
import { mtgCard, makeState, readyCreature, act } from '../../tests/harness.js';

describe('Vindicate', () => {
    it('destroys a target creature', () => {
        const s = makeState({
            floating: { player_1: 'CWB', player_2: '' },
            hand: { player_1: [mtgCard('v', 'vindicate')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('bear', 'elvish_mystic')] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'v', targets: ['bear'] });
        expect(cast.error).toBeUndefined();
        let t = act(cast.state, 'EXCHANGE_PRIORITY', 'player_1').state;
        t = act(t, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(t.fields.battlefield.player_2!.some(c => c.id === 'bear')).toBe(false);
        expect(t.fields.graveyard.player_2!.some(c => c.id === 'bear')).toBe(true);
    });

    it('can also target and destroy a land (ANY permanent, not just nonland)', () => {
        const s = makeState({
            floating: { player_1: 'CWB', player_2: '' },
            hand: { player_1: [mtgCard('v', 'vindicate')], player_2: [] },
            battlefield: { player_1: [], player_2: [{ ...mtgCard('isl', 'island'), counters: { tapped: false } }] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'v', targets: ['isl'] });
        expect(cast.error).toBeUndefined();
        let t = act(cast.state, 'EXCHANGE_PRIORITY', 'player_1').state;
        t = act(t, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(t.fields.battlefield.player_2!.some(c => c.id === 'isl')).toBe(false);
        expect(t.fields.graveyard.player_2!.some(c => c.id === 'isl')).toBe(true);
    });

    it('does not destroy an indestructible permanent (CR 702.12)', () => {
        const s = makeState({
            floating: { player_1: 'CWB', player_2: '' },
            hand: { player_1: [mtgCard('v', 'vindicate')], player_2: [] },
            battlefield: { player_1: [], player_2: [{ ...mtgCard('ring', 'the_one_ring'), counters: { tapped: false } }] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'v', targets: ['ring'] });
        expect(cast.error).toBeUndefined();
        let t = act(cast.state, 'EXCHANGE_PRIORITY', 'player_1').state;
        t = act(t, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(t.fields.battlefield.player_2!.some(c => c.id === 'ring')).toBe(true); // untouched
    });

    it('rejects a target that is not a permanent on the battlefield', () => {
        const s = makeState({
            floating: { player_1: 'CWB', player_2: '' },
            hand: { player_1: [mtgCard('v', 'vindicate')], player_2: [] },
        });
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'v', targets: ['player_2'] }).error).toBeDefined();
    });
});
