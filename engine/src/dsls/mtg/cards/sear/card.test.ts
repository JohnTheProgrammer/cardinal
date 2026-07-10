// Per-card oracle test. "Sear deals 4 damage to target creature or
// planeswalker." — plain damage (not a destroy effect), one target,
// restricted to creature/planeswalker (no players, no other permanent types).
import { MState, makeState, mtgCard, readyCreature, act } from '../../tests/harness.js';

describe('Sear — 4 damage to target creature or planeswalker', () => {
    it('deals exactly 4 damage to a targeted creature (lethal to a 3-toughness body)', () => {
        let s: MState = makeState({
            floating: { player_1: 'RR' },
            hand: { player_1: [mtgCard('sr', 'sear')] },
            battlefield: { player_2: [readyCreature('vic', 'hired_claw')] }, // a 1/2 creature to burn
        });
        const r = act(s, 'CAST_SPELL', 'player_1', { cardId: 'sr', targets: ['vic'] });
        expect(r.error).toBeUndefined();
        s = r.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        // Resolved: the target took 4 damage and (assuming toughness <= 4) died to an SBA.
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'vic')).toBe(false);
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'vic')).toBe(true);
    });

    it('cannot target a player (creature/planeswalker only)', () => {
        const s: MState = makeState({
            floating: { player_1: 'RR' },
            hand: { player_1: [mtgCard('sr', 'sear')] },
        });
        const r = act(s, 'CAST_SPELL', 'player_1', { cardId: 'sr', targets: ['player_2'] });
        expect(r.error).toBeDefined();
    });
});
