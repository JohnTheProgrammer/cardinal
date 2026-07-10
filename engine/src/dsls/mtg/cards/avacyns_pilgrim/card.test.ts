import { MState, mtgCard, makeState, readyCreature, act, calculatePower, calculateToughness } from '../../tests/harness.js';

describe("Avacyn's Pilgrim — 1/1 that taps for {W}", () => {
    it('is a 1/1 Human Monk', () => {
        const s = makeState({ battlefield: { player_1: [readyCreature('pilgrim', 'avacyns_pilgrim')], player_2: [] } });
        const p = s.fields.battlefield.player_1!.find(c => c.id === 'pilgrim')!;
        expect(calculatePower(s, p)).toBe(1);
        expect(calculateToughness(s, p)).toBe(1);
    });

    it('taps for {W} (but not while summoning sick)', () => {
        let s = makeState({ battlefield: { player_1: [readyCreature('pilgrim', 'avacyns_pilgrim')], player_2: [] } });
        const res = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'pilgrim' });
        expect(res.error).toBeUndefined();
        expect(res.state.counters.floating_mana.player_1).toBe('W');

        const sick = makeState({ battlefield: { player_1: [{ ...mtgCard('p2', 'avacyns_pilgrim'), counters: { tapped: false, summoningSickness: true, damage: 0 } }], player_2: [] } });
        expect(act(sick, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'p2' }).error).toMatch(/summoning sick/i);
    });
});
