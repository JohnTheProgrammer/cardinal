// Factory-built via vergeLand('thornspire_verge', ..., 'R', 'G',
// ['Mountain','Forest']). Oracle: "{T}: Add {R}. {T}: Add {G}. Activate only
// if you control a Mountain or a Forest." Central-wave coverage exists
// (cube-wave-4-the-land-base.test.ts); this is the co-located per-card test.
import { MState, mtgCard, makeState, act, MtgCardInstance } from '../../tests/harness.js';

const onField = (id: string, entityId: string, counters: Record<string, unknown> = {}) =>
    ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;

describe('Thornspire Verge — R unconditional, G only with a Mountain or Forest', () => {
    it('taps for R freely; G is rejected without a Mountain or Forest', () => {
        const s = makeState({ battlefield: { player_1: [onField('verge', 'thornspire_verge', { tapped: false })], player_2: [] } });
        const r = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'verge', abilityKey: 'r' });
        expect(r.error).toBeUndefined();
        expect(r.state.counters.floating_mana.player_1).toBe('R');

        const g = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'verge', abilityKey: 'g' });
        expect(g.error).toContain('activate only if');
    });

    it('taps for G once a Mountain or Forest is controlled', () => {
        const withForest = makeState({
            battlefield: { player_1: [onField('verge', 'thornspire_verge', { tapped: false }), onField('f1', 'forest', { tapped: true })], player_2: [] },
        });
        const g1 = act(withForest, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'verge', abilityKey: 'g' });
        expect(g1.error).toBeUndefined();
        expect(g1.state.counters.floating_mana.player_1).toBe('G');

        const withMountain = makeState({
            battlefield: { player_1: [onField('verge', 'thornspire_verge', { tapped: false }), onField('m1', 'mountain', { tapped: true })], player_2: [] },
        });
        const g2 = act(withMountain, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'verge', abilityKey: 'g' });
        expect(g2.error).toBeUndefined();
        expect(g2.state.counters.floating_mana.player_1).toBe('G');
    });
});
