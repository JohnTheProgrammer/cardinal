// Per-card oracle test, co-located with the card def.
import { makeState, mtgCard, act, calculatePower, calculateToughness, hasKeyword } from '../../tests/harness.js';

describe('Spectral Sailor — {U} 1/1 Flash Flying, {3}{U}: Draw a card', () => {
    it('is a 1/1 flyer with the printed stats', () => {
        const s = makeState({
            battlefield: { player_1: [{ ...mtgCard('sail', 'spectral_sailor'), counters: { tapped: false, summoningSickness: false, damage: 0 } }], player_2: [] },
        });
        const sail = s.fields.battlefield.player_1!.find(c => c.id === 'sail')!;
        expect(sail.manaCost).toBe('U');
        expect(calculatePower(s, sail as Parameters<typeof calculatePower>[1])).toBe(1);
        expect(calculateToughness(s, sail as Parameters<typeof calculateToughness>[1])).toBe(1);
        expect(hasKeyword(s, sail as Parameters<typeof hasKeyword>[1], 'flying')).toBe(true);
    });

    it('can be flashed in on the opponent turn (instant-speed cast)', () => {
        let s = makeState({
            activePlayerId: 'player_2', priority: 'player_1',
            floating: { player_1: 'U', player_2: '' },
            hand: { player_1: [mtgCard('sail', 'spectral_sailor')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'sail' });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'sail')).toBe(true);
    });

    it('{3}{U}: draw a card, requires tapping and paying the mana', () => {
        const s = makeState({
            floating: { player_1: 'UUUU', player_2: '' },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
            battlefield: { player_1: [{ ...mtgCard('sail', 'spectral_sailor'), counters: { tapped: false, summoningSickness: false, damage: 0 } }], player_2: [] },
        });
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'sail', abilityKey: 'draw' });
        expect(res.error).toBeUndefined();
        let t = res.state;
        t = act(t, 'EXCHANGE_PRIORITY', 'player_1').state;
        t = act(t, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves
        expect(t.fields.hand.player_1!.map(c => c.id)).toEqual(['d1']);
        expect(t.counters.floating_mana.player_1).toBe('');
    });
});
