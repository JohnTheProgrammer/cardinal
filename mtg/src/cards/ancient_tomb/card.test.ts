import { MState, mtgCard, makeState, act } from '../../tests/harness.js';

describe('Ancient Tomb — {T}: Add {C}{C}, 2 damage to you', () => {
    it('taps for CC and deals 2 damage to its controller', () => {
        let s = makeState({
            battlefield: { player_1: [{ ...mtgCard('tomb', 'ancient_tomb'), counters: { tapped: false } }], player_2: [] },
        });
        const res = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'tomb' });
        expect(res.error).toBeUndefined();
        s = res.state;
        expect(s.counters.floating_mana.player_1).toBe('CC');
        expect(s.counters.health.player_1).toBe(18);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'tomb')!.counters?.tapped).toBe(true);
    });

    it('the colorless mana is never auto-planned (hidden-resource land) — casting still requires an explicit tap', () => {
        const s = makeState({
            hand: { player_1: [mtgCard('sol', 'sol_ring')], player_2: [] },
            battlefield: { player_1: [{ ...mtgCard('tomb', 'ancient_tomb'), counters: { tapped: false } }], player_2: [] },
        });
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'sol' }).error).toContain('not enough mana');
        let t = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'tomb' }).state;
        t = act(t, 'CAST_SPELL', 'player_1', { cardId: 'sol' }).state;
        t = act(t, 'EXCHANGE_PRIORITY', 'player_1').state;
        t = act(t, 'EXCHANGE_PRIORITY', 'player_2').state; // spell resolves
        expect(t.fields.battlefield.player_1!.some(c => c.id === 'sol')).toBe(true);
    });
});
