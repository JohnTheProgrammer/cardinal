import { makeState, mtgCard, readyCreature, act } from '../../tests/harness.js';

describe("Snuff Out — pay 4 life instead of {3}{B} while you control a Swamp; destroy target nonblack creature", () => {
    it('pays 4 life (no mana) while controlling a Swamp, destroying a nonblack creature', () => {
        let s = makeState({
            floating: { player_1: '' },
            health: { player_1: 20, player_2: 20 },
            hand: { player_1: [mtgCard('so', 'snuff_out')] },
            battlefield: {
                player_1: [{ ...mtgCard('sw', 'swamp'), counters: { tapped: false } }],
                player_2: [readyCreature('sailor', 'spectral_sailor')], // blue, nonblack
            },
        });
        const res = act(s, 'CAST_SPELL', 'player_1', { cardId: 'so', targets: ['sailor'], method: 'free' });
        expect(res.error).toBeUndefined();
        s = res.state;
        expect(s.counters.health.player_1).toBe(16); // paid 4 life
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves
        expect(s.fields.battlefield.player_2).toHaveLength(0);
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'sailor')).toBe(true);
    });

    it('rejects the free-life alt cost with no Swamp in play', () => {
        let s = makeState({
            floating: { player_1: '' },
            health: { player_1: 20, player_2: 20 },
            hand: { player_1: [mtgCard('so', 'snuff_out')] },
            battlefield: { player_1: [], player_2: [readyCreature('sailor', 'spectral_sailor')] },
        });
        const res = act(s, 'CAST_SPELL', 'player_1', { cardId: 'so', targets: ['sailor'], method: 'free' });
        expect(res.error).toBeDefined();
    });

    it('rejects targeting a black creature', () => {
        let s = makeState({
            floating: { player_1: '3BBB' },
            health: { player_1: 20, player_2: 20 },
            hand: { player_1: [mtgCard('so', 'snuff_out')] },
            battlefield: { player_1: [], player_2: [readyCreature('sk', 'skeleton_token')] }, // black
        });
        const res = act(s, 'CAST_SPELL', 'player_1', { cardId: 'so', targets: ['sk'] });
        expect(res.error).toBeDefined();
    });

    it('does NOT destroy an indestructible nonblack creature (routes through destroyPermanent)', () => {
        let s = makeState({
            floating: { player_1: '' },
            health: { player_1: 20, player_2: 20 },
            hand: { player_1: [mtgCard('so', 'snuff_out')] },
            battlefield: {
                player_1: [{ ...mtgCard('sw', 'swamp'), counters: { tapped: false } }],
                player_2: [{ ...mtgCard('sailor', 'spectral_sailor'), counters: { tapped: false, summoningSickness: false, damage: 0, indestructibleCounter: true } }],
            },
        });
        const res = act(s, 'CAST_SPELL', 'player_1', { cardId: 'so', targets: ['sailor'], method: 'free' });
        expect(res.error).toBeUndefined();
        s = res.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves — indestructible survives
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'sailor')).toBe(true);
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'sailor')).toBe(false);
    });
});
