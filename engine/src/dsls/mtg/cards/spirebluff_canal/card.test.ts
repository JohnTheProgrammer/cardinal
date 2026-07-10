// Factory-built via fastland('spirebluff_canal', ..., ['U','R']).
// Reference pattern: botanical_sanctum/card.test.ts.
import { mtgCard, makeState, act } from '../../tests/harness.js';

describe('Spirebluff Canal — fastland, taps for U or R', () => {
    it('enters untapped with two or fewer other lands, tapped with three', () => {
        const artifact = (id: string, entityId: string) => ({ ...mtgCard(id, entityId), counters: {} });
        const run = (others: number) => {
            let s = makeState({
                hand: { player_1: [mtgCard('canal', 'spirebluff_canal')], player_2: [] },
                battlefield: { player_1: Array.from({ length: others }, (_, i) => artifact(`l${i}`, 'island')), player_2: [] },
            });
            s = act(s, 'PLAY_LAND', 'player_1', { cardId: 'canal' }).state;
            return s.fields.battlefield.player_1!.find(c => c.id === 'canal')!.counters?.tapped;
        };
        expect(run(2)).toBe(false);
        expect(run(3)).toBe(true);
    });

    it('taps for U or R', () => {
        const s = makeState({ battlefield: { player_1: [{ ...mtgCard('canal', 'spirebluff_canal'), counters: { tapped: false } }], player_2: [] } });
        const u = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'canal', abilityKey: 'u' });
        expect(u.error).toBeUndefined();
        expect(u.state.counters.floating_mana.player_1).toBe('U');
        const r = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'canal', abilityKey: 'r' });
        expect(r.error).toBeUndefined();
        expect(r.state.counters.floating_mana.player_1).toBe('R');
    });
});
