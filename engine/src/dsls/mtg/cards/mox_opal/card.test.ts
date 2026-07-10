// Per-card oracle test. Oracle: Legendary Artifact.
// "Metalcraft — {T}: Add one mana of any color. Activate only if you control
//  three or more artifacts."
import { makeState, mtgCard, act, MtgCardInstance } from '../../tests/harness.js';

const art = (id: string, entityId: string) => ({ ...mtgCard(id, entityId), counters: { tapped: false } } as MtgCardInstance);

describe('Mox Opal — Metalcraft', () => {
    it('cannot tap for mana with fewer than three artifacts', () => {
        const s = makeState({ battlefield: { player_1: [art('opal', 'mox_opal'), art('a2', 'mox_pearl')], player_2: [] } });
        const r = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'opal', abilityKey: 'w' });
        expect(r.error).toBeTruthy();
    });

    it('with three or more artifacts, taps for any one color', () => {
        let s = makeState({
            battlefield: { player_1: [art('opal', 'mox_opal'), art('a2', 'mox_pearl'), art('a3', 'mox_jet')], player_2: [] },
        });
        const r = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'opal', abilityKey: 'u' });
        expect(r.error).toBeUndefined();
        s = r.state;
        expect(s.counters.floating_mana.player_1).toBe('U');
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'opal')!.counters!.tapped).toBe(true);
    });
});
