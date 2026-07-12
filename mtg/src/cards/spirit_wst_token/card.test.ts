// Per-card oracle test, co-located with the card def. Minted by
// Wan Shi Tong, All-Knowing — a 1/1 colorless Spirit that can't block or be
// blocked by non-Spirit creatures (enforced by declare_blockers/card.ts's
// blockRestrictSubtype check, both directions).
import { makeState, readyCreature, calculatePower, calculateToughness, currentSubtypes, instanceColors, declareAttackers, declareBlockers } from '../../tests/harness.js';

describe("Spirit token (WST) — 1/1 colorless, can't block/be blocked by non-Spirits", () => {
    it('is a 1/1 colorless Spirit with no evasion keyword', () => {
        const s = makeState({ battlefield: { player_1: [readyCreature('sp', 'spirit_wst_token')], player_2: [] } });
        const sp = s.fields.battlefield.player_1!.find(c => c.id === 'sp')!;
        expect(currentSubtypes(s, sp as Parameters<typeof currentSubtypes>[1])).toEqual(['Spirit']);
        expect(calculatePower(s, sp as Parameters<typeof calculatePower>[1])).toBe(1);
        expect(calculateToughness(s, sp as Parameters<typeof calculateToughness>[1])).toBe(1);
        expect(instanceColors(sp)).toEqual([]);
    });

    it('as an attacker, cannot be blocked by a non-Spirit creature', () => {
        let s = makeState({
            activePlayerId: 'player_1', phaseId: 'combat_attackers',
            battlefield: { player_1: [readyCreature('sp', 'spirit_wst_token')], player_2: [readyCreature('bear', 'grizzly_bears')] },
        });
        s = declareAttackers(s, 'player_1', ['sp']).state;
        s = { ...s, turnState: { ...s.turnState, phaseId: 'combat_blockers' } };
        const res = declareBlockers(s, 'player_2', [{ blockerId: 'bear', attackerId: 'sp' }]);
        expect(res.error).toMatch(/spirit/i);
    });

    it('as a blocker, cannot block a non-Spirit attacker', () => {
        let s = makeState({
            activePlayerId: 'player_2', phaseId: 'combat_attackers',
            battlefield: { player_2: [readyCreature('bear', 'grizzly_bears')], player_1: [readyCreature('sp', 'spirit_wst_token')] },
        });
        s = declareAttackers(s, 'player_2', ['bear']).state;
        s = { ...s, turnState: { ...s.turnState, phaseId: 'combat_blockers' } };
        const res = declareBlockers(s, 'player_1', [{ blockerId: 'sp', attackerId: 'bear' }]);
        expect(res.error).toMatch(/spirit/i);
    });
});
