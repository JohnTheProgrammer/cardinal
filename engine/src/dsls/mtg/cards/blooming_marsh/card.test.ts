import { MState, mtgCard, makeState, act } from '../../tests/harness.js';

describe('Blooming Marsh — fastland, taps for B or G', () => {
    it('enters untapped with two or fewer other lands, tapped with three', () => {
        const artifact = (id: string, entityId: string) => ({ ...mtgCard(id, entityId), counters: {} });
        const run = (others: number) => {
            let s = makeState({
                hand: { player_1: [mtgCard('marsh', 'blooming_marsh')], player_2: [] },
                battlefield: { player_1: Array.from({ length: others }, (_, i) => artifact(`l${i}`, 'island')), player_2: [] },
            });
            s = act(s, 'PLAY_LAND', 'player_1', { cardId: 'marsh' }).state;
            return s.fields.battlefield.player_1!.find(c => c.id === 'marsh')!.counters?.tapped;
        };
        expect(run(2)).toBe(false);
        expect(run(3)).toBe(true);
    });

    it('taps for B or G', () => {
        const s = makeState({ battlefield: { player_1: [{ ...mtgCard('marsh', 'blooming_marsh'), counters: { tapped: false } }], player_2: [] } });
        const b = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'marsh', abilityKey: 'b' });
        expect(b.error).toBeUndefined();
        expect(b.state.counters.floating_mana.player_1).toBe('B');
        const g = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'marsh', abilityKey: 'g' });
        expect(g.error).toBeUndefined();
        expect(g.state.counters.floating_mana.player_1).toBe('G');
    });
});
