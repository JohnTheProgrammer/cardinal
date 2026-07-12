import { MState, mtgCard, makeState, act } from '../../tests/harness.js';

describe('Botanical Sanctum — fastland, taps for G or U', () => {
    it('enters untapped with two or fewer other lands, tapped with three', () => {
        const artifact = (id: string, entityId: string) => ({ ...mtgCard(id, entityId), counters: {} });
        const run = (others: number) => {
            let s = makeState({
                hand: { player_1: [mtgCard('sanctum', 'botanical_sanctum')], player_2: [] },
                battlefield: { player_1: Array.from({ length: others }, (_, i) => artifact(`l${i}`, 'island')), player_2: [] },
            });
            s = act(s, 'PLAY_LAND', 'player_1', { cardId: 'sanctum' }).state;
            return s.fields.battlefield.player_1!.find(c => c.id === 'sanctum')!.counters?.tapped;
        };
        expect(run(2)).toBe(false);
        expect(run(3)).toBe(true);
    });

    it('taps for G or U', () => {
        const s = makeState({ battlefield: { player_1: [{ ...mtgCard('sanctum', 'botanical_sanctum'), counters: { tapped: false } }], player_2: [] } });
        const g = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'sanctum', abilityKey: 'g' });
        expect(g.error).toBeUndefined();
        expect(g.state.counters.floating_mana.player_1).toBe('G');
        const u = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'sanctum', abilityKey: 'u' });
        expect(u.error).toBeUndefined();
        expect(u.state.counters.floating_mana.player_1).toBe('U');
    });
});
