// Per-card oracle test, co-located with the card def.
// Oracle: {4}{U}{U} Sorcery — "Return all permanents to their owners' hands."
import { mtgCard, makeState, readyCreature, act } from '../../tests/harness.js';

describe('Upheaval', () => {
    it("returns every permanent on both sides — lands, creatures, artifacts — to owners' hands", () => {
        const s = makeState({
            floating: { player_1: 'CCCCUU', player_2: '' },
            hand: { player_1: [mtgCard('up', 'upheaval')], player_2: [] },
            battlefield: {
                player_1: [
                    { ...mtgCard('l1', 'island'), counters: { tapped: false } },
                    readyCreature('bear1', 'elvish_mystic'),
                    { ...mtgCard('map', 'expedition_map'), counters: { tapped: false } },
                ],
                player_2: [
                    { ...mtgCard('l2', 'mountain'), counters: { tapped: false } },
                    readyCreature('bear2', 'elvish_mystic'),
                ],
            },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'up' });
        expect(cast.error).toBeUndefined();
        let t = act(cast.state, 'EXCHANGE_PRIORITY', 'player_1').state;
        t = act(t, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves
        expect(t.fields.battlefield.player_1).toHaveLength(0);
        expect(t.fields.battlefield.player_2).toHaveLength(0);
        const p1HandIds = t.fields.hand.player_1!.map(c => c.id);
        const p2HandIds = t.fields.hand.player_2!.map(c => c.id);
        expect(p1HandIds).toEqual(expect.arrayContaining(['l1', 'bear1', 'map']));
        expect(p2HandIds).toEqual(expect.arrayContaining(['l2', 'bear2']));
        // Upheaval itself is a sorcery — it went to the graveyard as normal, not returned to hand.
        expect(t.fields.graveyard.player_1!.some(c => c.id === 'up')).toBe(true);
    });

    it('bounced TOKEN permanents cease to exist rather than sitting in hand', () => {
        const s = makeState({
            floating: { player_1: 'CCCCUU', player_2: '' },
            hand: { player_1: [mtgCard('up', 'upheaval')], player_2: [] },
            battlefield: {
                player_1: [{ ...readyCreature('tok', 'thopter_token'), isToken: true }],
                player_2: [],
            },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'up' });
        expect(cast.error).toBeUndefined();
        let t = act(cast.state, 'EXCHANGE_PRIORITY', 'player_1').state;
        t = act(t, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(t.fields.battlefield.player_1).toHaveLength(0);
        expect(t.fields.hand.player_1!.some(c => c.id === 'tok')).toBe(false);
    });
});
