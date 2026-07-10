import { MState, mtgCard, makeState, act, drainStack } from '../../tests/harness.js';

describe('Hymn to Tourach', () => {
    it('target player discards two cards at random', () => {
        let s = makeState({
            floating: { player_1: 'BB' },
            hand: {
                player_1: [mtgCard('hy', 'hymn_to_tourach')],
                player_2: [mtgCard('c1', 'island'), mtgCard('c2', 'mountain'), mtgCard('c3', 'forest')],
            },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'hy', targets: ['player_2'] });
        expect(cast.error).toBeUndefined();
        s = drainStack(cast.state);
        expect(s.fields.hand.player_2).toHaveLength(1); // 3 - 2 discarded
        expect(s.fields.graveyard.player_2).toHaveLength(2);
    });

    it('with only one card in hand, discards just that one (bounded by hand size)', () => {
        let s = makeState({
            floating: { player_1: 'BB' },
            hand: { player_1: [mtgCard('hy', 'hymn_to_tourach')], player_2: [mtgCard('c1', 'island')] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'hy', targets: ['player_2'] });
        s = drainStack(cast.state);
        expect(s.fields.hand.player_2).toHaveLength(0);
        expect(s.fields.graveyard.player_2).toHaveLength(1);
    });

    it('with an empty hand, does nothing (no error, no discard)', () => {
        let s = makeState({
            floating: { player_1: 'BB' },
            hand: { player_1: [mtgCard('hy', 'hymn_to_tourach')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'hy', targets: ['player_2'] });
        expect(cast.error).toBeUndefined();
        s = drainStack(cast.state);
        expect(s.fields.hand.player_2).toHaveLength(0);
        expect(s.fields.graveyard.player_2 ?? []).toHaveLength(0);
    });
});
