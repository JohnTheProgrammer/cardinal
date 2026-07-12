import { MState, mtgCard, makeState, act } from '../../tests/harness.js';

describe('Blood token — {1}, {T}, discard, sacrifice: draw a card', () => {
    it('pays all four costs and draws a card', () => {
        let s = makeState({
            floating: { player_1: 'C', player_2: '' },
            hand: { player_1: [mtgCard('junk', 'island')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'mountain')], player_2: [] },
            battlefield: { player_1: [{ ...mtgCard('blood', 'blood_token'), counters: { tapped: false } }], player_2: [] },
        });
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'blood', abilityKey: 'bleed', payment: { discard: ['junk'] } });
        expect(res.error).toBeUndefined();
        s = res.state;
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'junk')).toBe(true); // discarded
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'blood')).toBe(false); // sacrificed
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves
        expect(s.fields.hand.player_1!.map(c => c.id)).toEqual(['d1']);
    });

    it('fails without a card to discard', () => {
        const s = makeState({
            floating: { player_1: 'C', player_2: '' },
            hand: { player_1: [], player_2: [] },
            battlefield: { player_1: [{ ...mtgCard('blood', 'blood_token'), counters: { tapped: false } }], player_2: [] },
        });
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'blood', abilityKey: 'bleed', payment: { discard: [] } }).error).toBeDefined();
    });
});
