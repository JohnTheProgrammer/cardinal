// Per-card oracle test, co-located with the card def.
import { makeState, readyCreature, calculatePower, calculateToughness, hasKeyword, declareAttackers, declareBlockers, currentSubtypes, mtgDsl } from '../../tests/harness.js';

describe('Faerie token — 1/1 blue flying', () => {
    it('is a blue Faerie (oracle: blue Faerie creature token)', () => {
        expect(mtgDsl.cards!['faerie_token']!.colors).toEqual(['U']);
    });

    it('is a 1/1 Faerie with flying', () => {
        const s = makeState({
            battlefield: { player_1: [readyCreature('f1', 'faerie_token')], player_2: [] },
        });
        const f = s.fields.battlefield.player_1!.find(c => c.id === 'f1')!;
        expect(currentSubtypes(s, f as Parameters<typeof currentSubtypes>[1])).toEqual(['Faerie']);
        expect(calculatePower(s, f as Parameters<typeof calculatePower>[1])).toBe(1);
        expect(calculateToughness(s, f as Parameters<typeof calculateToughness>[1])).toBe(1);
        expect(hasKeyword(s, f as Parameters<typeof hasKeyword>[1], 'flying')).toBe(true);
    });

    it('as an attacker, can only be blocked by flying or reach', () => {
        let s = makeState({
            activePlayerId: 'player_1', phaseId: 'combat_attackers',
            battlefield: { player_1: [readyCreature('f1', 'faerie_token')], player_2: [readyCreature('grounded', 'elvish_mystic')] },
        });
        s = declareAttackers(s, 'player_1', ['f1']).state;
        s = { ...s, turnState: { ...s.turnState, phaseId: 'combat_blockers' } };
        const res = declareBlockers(s, 'player_2', [{ blockerId: 'grounded', attackerId: 'f1' }]);
        expect(res.error).toMatch(/flying/i);
    });
});
