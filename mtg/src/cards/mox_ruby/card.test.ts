// Per-card oracle test. Oracle: {0} Artifact. "{T}: Add {R}."
import { makeState, mtgCard, act, MtgCardInstance } from '../../tests/harness.js';

describe('Mox Ruby', () => {
    it('casts for {0}', () => {
        let s = makeState({ hand: { player_1: [mtgCard('mx', 'mox_ruby')], player_2: [] } });
        const r = act(s, 'CAST_SPELL', 'player_1', { cardId: 'mx' });
        expect(r.error).toBeUndefined();
        s = act(r.state, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'mx')).toBe(true);
    });

    it('{T}: Add {R}', () => {
        const mox = { ...mtgCard('mx', 'mox_ruby'), counters: { tapped: false } } as MtgCardInstance;
        let s = makeState({ battlefield: { player_1: [mox], player_2: [] } });
        const r = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'mx' });
        expect(r.error).toBeUndefined();
        s = r.state;
        expect(s.counters.floating_mana.player_1).toBe('R');
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'mx')!.counters!.tapped).toBe(true);
    });
});
