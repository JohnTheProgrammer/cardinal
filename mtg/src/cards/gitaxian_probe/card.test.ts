import { MState, mtgCard, makeState, act, drainStack } from '../../tests/harness.js';

describe('Gitaxian Probe', () => {
    it('cast for {U}: looks at target hand and draws a card', () => {
        let s = makeState({
            floating: { player_1: 'U' },
            hand: { player_1: [mtgCard('gp', 'gitaxian_probe')], player_2: [mtgCard('secret', 'island')] },
            deck: { player_1: [mtgCard('d1', 'mountain')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'gp', targets: ['player_2'] });
        expect(cast.error).toBeUndefined();
        s = drainStack(cast.state);
        expect(s.fields.hand.player_1!.some(c => c.id === 'd1')).toBe(true); // drew a card
        // The reveal is transient (the delta shows it, not the persisted state) —
        // just assert no error and the target's hand is untouched.
        expect(s.fields.hand.player_2!.some(c => c.id === 'secret')).toBe(true);
    });

    it("Phyrexian mana: paying 2 life instead of {U} still resolves", () => {
        let s = makeState({
            floating: { player_1: '' },
            health: { player_1: 20, player_2: 20 },
            hand: { player_1: [mtgCard('gp', 'gitaxian_probe')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'mountain')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'gp', targets: ['player_2'], payment: { phyrexianLife: 1 } });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        expect(s.counters.health.player_1).toBe(18); // paid 2 life instead of {U}
        s = drainStack(s);
        expect(s.fields.hand.player_1!.some(c => c.id === 'd1')).toBe(true);
    });

    it('requires exactly one target player', () => {
        const s = makeState({
            floating: { player_1: 'U' },
            hand: { player_1: [mtgCard('gp', 'gitaxian_probe')], player_2: [] },
        });
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'gp', targets: [] }).error).toBeDefined();
    });
});
