import { MState, mtgCard, makeState, act } from '../../tests/harness.js';

describe('Blackcleave Cliffs — fastland, taps for B or R', () => {
    it('enters untapped with two or fewer other lands, tapped with three', () => {
        const artifact = (id: string, entityId: string) => ({ ...mtgCard(id, entityId), counters: {} });
        const run = (others: number) => {
            let s = makeState({
                hand: { player_1: [mtgCard('cliffs', 'blackcleave_cliffs')], player_2: [] },
                battlefield: { player_1: Array.from({ length: others }, (_, i) => artifact(`l${i}`, 'island')), player_2: [] },
            });
            s = act(s, 'PLAY_LAND', 'player_1', { cardId: 'cliffs' }).state;
            return s.fields.battlefield.player_1!.find(c => c.id === 'cliffs')!.counters?.tapped;
        };
        expect(run(2)).toBe(false);
        expect(run(3)).toBe(true);
    });

    it('taps for B or R', () => {
        const s = makeState({ battlefield: { player_1: [{ ...mtgCard('cliffs', 'blackcleave_cliffs'), counters: { tapped: false } }], player_2: [] } });
        const b = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'cliffs', abilityKey: 'b' });
        expect(b.error).toBeUndefined();
        expect(b.state.counters.floating_mana.player_1).toBe('B');
        const r = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'cliffs', abilityKey: 'r' });
        expect(r.error).toBeUndefined();
        expect(r.state.counters.floating_mana.player_1).toBe('R');
    });
});
