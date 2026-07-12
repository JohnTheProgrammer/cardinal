// Per-card oracle test for Wrath of God — "Destroy all creatures. They can't
// be regenerated." Destruction routes through destroyPermanent; the sweep hits
// both players' creatures in one batch, and non-creatures are untouched.
import { mtgCard, makeState, readyCreature, act } from '../../tests/harness.js';

describe('Wrath of God — destroy all creatures', () => {
    it('BATCHED: destroys every creature on both battlefields, sparing non-creatures', () => {
        let s = makeState({
            floating: { player_1: 'CCWW', player_2: '' }, // {2}{W}{W}
            hand: { player_1: [mtgCard('wr', 'wrath_of_god')], player_2: [] },
            battlefield: {
                player_1: [readyCreature('c1', 'birds_of_paradise'), { ...mtgCard('rock', 'basalt_monolith'), counters: { tapped: false } }],
                player_2: [readyCreature('c2', 'birds_of_paradise'), readyCreature('c3', 'birds_of_paradise')],
            },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'wr' });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves → sweep

        // Every creature destroyed, into its owner's graveyard.
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'c1')).toBe(false);
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'c2' || c.id === 'c3')).toBe(false);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'c1')).toBe(true);
        expect(s.fields.graveyard.player_2!.map(c => c.id)).toEqual(expect.arrayContaining(['c2', 'c3']));
        // The non-creature artifact survives.
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'rock')).toBe(true);
    });
});
