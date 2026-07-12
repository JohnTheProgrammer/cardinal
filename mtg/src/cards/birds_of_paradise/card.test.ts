import { MState, mtgCard, makeState, readyCreature, act, calculatePower, calculateToughness, hasKeyword } from '../../tests/harness.js';

describe('Birds of Paradise — 0/1 flying, taps for any one color', () => {
    it('is a 0/1 flying Bird', () => {
        const s = makeState({ battlefield: { player_1: [readyCreature('birds', 'birds_of_paradise')], player_2: [] } });
        const birds = s.fields.battlefield.player_1!.find(c => c.id === 'birds')!;
        expect(calculatePower(s, birds)).toBe(0);
        expect(calculateToughness(s, birds)).toBe(1);
        expect(hasKeyword(s, birds, 'flying')).toBe(true);
    });

    it('taps for any one of the five colors, chosen by abilityKey', () => {
        const s = makeState({ battlefield: { player_1: [readyCreature('birds', 'birds_of_paradise')], player_2: [] } });
        for (const [key, color] of [['w', 'W'], ['u', 'U'], ['b', 'B'], ['r', 'R'], ['g', 'G']] as const) {
            const res = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'birds', abilityKey: key });
            expect(res.error).toBeUndefined();
            expect(res.state.counters.floating_mana.player_1).toBe(color);
        }
    });

    it('cannot tap for mana while summoning sick', () => {
        const sick = makeState({ battlefield: { player_1: [{ ...mtgCard('b2', 'birds_of_paradise'), counters: { tapped: false, summoningSickness: true, damage: 0 } }], player_2: [] } });
        expect(act(sick, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'b2', abilityKey: 'g' }).error).toMatch(/summoning sick/i);
    });
});
