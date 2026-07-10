import { MState, makeState, readyCreature, act } from '../../tests/harness.js';

describe('Taiga — original R/G dual', () => {
    it('taps for {R} or {G}, untapped, with no ETB drawback', () => {
        const s0: MState = makeState({ battlefield: { player_1: [readyCreature('t1', 'taiga')], player_2: [] } });
        expect(s0.fields.battlefield.player_1![0]!.counters?.tapped).toBe(false);
        expect(s0.fields.pending_choices).toHaveLength(0); // no shock/surveil-style entry choice

        const red = act(s0, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 't1', abilityKey: 'r' });
        expect(red.error).toBeUndefined();
        expect(red.state.counters.floating_mana.player_1).toBe('R');
    });

    it('the same land, fresh, can instead tap for {G}', () => {
        const s0: MState = makeState({ battlefield: { player_1: [readyCreature('t1', 'taiga')], player_2: [] } });
        const green = act(s0, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 't1', abilityKey: 'g' });
        expect(green.error).toBeUndefined();
        expect(green.state.counters.floating_mana.player_1).toBe('G');
    });

    it('really entering the battlefield (a real cast) leaves it untapped, unlike a shockland', () => {
        let s: MState = makeState({ hand: { player_1: [{ id: 't1', entityId: 'taiga', name: 'Taiga', types: ['land'] }], player_2: [] } });
        const res = act(s, 'PLAY_LAND', 'player_1', { cardId: 't1' });
        expect(res.error).toBeUndefined();
        s = res.state;
        expect(s.fields.pending_choices).toHaveLength(0);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 't1')!.counters?.tapped).toBe(false);
    });
});
