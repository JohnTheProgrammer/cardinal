// Per-card oracle test. Oracle: {0} Artifact. "{T}: Add {G}."
import { makeState, mtgCard, act, MtgCardInstance } from '../../tests/harness.js';

describe('Mox Emerald', () => {
    it('casts for {0}', () => {
        let s = makeState({ hand: { player_1: [mtgCard('mx', 'mox_emerald')], player_2: [] } });
        const r = act(s, 'CAST_SPELL', 'player_1', { cardId: 'mx' });
        expect(r.error).toBeUndefined();
        s = act(r.state, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves onto the battlefield
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'mx')).toBe(true);
    });

    it('{T}: Add {G}', () => {
        const mox = { ...mtgCard('mx', 'mox_emerald'), counters: { tapped: false } } as MtgCardInstance;
        let s = makeState({ battlefield: { player_1: [mox], player_2: [] } });
        const r = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'mx' });
        expect(r.error).toBeUndefined();
        s = r.state;
        expect(s.counters.floating_mana.player_1).toBe('G');
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'mx')!.counters!.tapped).toBe(true);
    });
});
