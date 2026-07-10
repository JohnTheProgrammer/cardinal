// Per-card oracle test, co-located with the card def.
import { makeState, readyCreature, declareAttackers, calculatePower, calculateToughness, hasKeyword } from '../../tests/harness.js';

describe('Drone token — 1/1 flying artifact creature', () => {
    it('is a 1/1 with flying', () => {
        const s = makeState({
            battlefield: { player_1: [readyCreature('d1', 'drone_token')], player_2: [] },
        });
        const d = s.fields.battlefield.player_1!.find(c => c.id === 'd1')!;
        expect(calculatePower(s, d as Parameters<typeof calculatePower>[1])).toBe(1);
        expect(calculateToughness(s, d as Parameters<typeof calculateToughness>[1])).toBe(1);
        expect(hasKeyword(s, d as Parameters<typeof hasKeyword>[1], 'flying')).toBe(true);
    });

    it('can attack in the air', () => {
        let s = makeState({
            activePlayerId: 'player_1', phaseId: 'combat_attackers',
            battlefield: { player_1: [readyCreature('d1', 'drone_token')], player_2: [] },
        });
        const res = declareAttackers(s, 'player_1', ['d1']);
        expect(res.error).toBeUndefined();
        expect(res.state.fields.battlefield.player_1!.find(c => c.id === 'd1')!.counters!.attacking).toBe(true);
    });
});
