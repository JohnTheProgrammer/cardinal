import { makeState, mtgCard, act } from '../../tests/harness.js';

describe('Strip Mine', () => {
    it('taps for {C}', () => {
        const s = makeState({
            battlefield: { player_1: [{ ...mtgCard('sm', 'strip_mine'), counters: { tapped: false } }], player_2: [] },
        });
        const res = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'sm' });
        expect(res.error).toBeUndefined();
        expect(res.state.counters.floating_mana.player_1).toBe('C');
    });

    it('sacrifices itself to destroy a target land, removing Strip Mine from the battlefield too', () => {
        let s = makeState({
            battlefield: {
                player_1: [{ ...mtgCard('sm', 'strip_mine'), counters: { tapped: false } }],
                player_2: [{ ...mtgCard('isl', 'island'), counters: { tapped: false } }],
            },
        });
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'sm', abilityKey: 'strip', targets: ['isl'] });
        expect(res.error).toBeUndefined();
        s = res.state;
        // The activated ability goes on the stack — pass priority both ways to resolve it.
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'isl')).toBe(false);
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'isl')).toBe(true);
        // Sacrificing Strip Mine as the ability's cost removes IT too, to its own graveyard.
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'sm')).toBe(false);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'sm')).toBe(true);
    });

    it('cannot target a nonland permanent', () => {
        const s = makeState({
            battlefield: {
                player_1: [{ ...mtgCard('sm', 'strip_mine'), counters: { tapped: false } }],
                player_2: [{ ...mtgCard('bear', 'grizzly_bears'), counters: { tapped: false, summoningSickness: false, damage: 0 } }],
            },
        });
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'sm', abilityKey: 'strip', targets: ['bear'] });
        expect(res.error).toBeDefined();
    });
});
