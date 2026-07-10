// Per-card oracle test, co-located with the card def.
import { makeState, mtgCard, act } from '../../tests/harness.js';

describe('Sol Ring — {1} artifact, taps for {C}{C}', () => {
    it('costs {1} and taps for two colorless mana', () => {
        const s = makeState({
            battlefield: { player_1: [{ ...mtgCard('ring', 'sol_ring'), counters: { tapped: false } }], player_2: [] },
        });
        const ring = s.fields.battlefield.player_1!.find(c => c.id === 'ring')!;
        expect(ring.manaCost).toBe('1');
        const res = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'ring' });
        expect(res.error).toBeUndefined();
        expect(res.state.counters.floating_mana.player_1).toBe('CC');
        expect(res.state.fields.battlefield.player_1!.find(c => c.id === 'ring')!.counters?.tapped).toBe(true);
    });

    it('is castable for {1} from hand', () => {
        const s = makeState({ floating: { player_1: 'C', player_2: '' }, hand: { player_1: [mtgCard('ring', 'sol_ring')], player_2: [] } });
        const res = act(s, 'CAST_SPELL', 'player_1', { cardId: 'ring' });
        expect(res.error).toBeUndefined();
        expect(res.state.fields.stack.map(c => c.id)).toEqual(['ring']);
    });
});
