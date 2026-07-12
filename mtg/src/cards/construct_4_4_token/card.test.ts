// Per-card oracle test, co-located with the card def.
import { makeState, readyCreature, declareAttackers, calculatePower, calculateToughness } from '../../tests/harness.js';

describe('Construct token — vanilla 4/4 artifact creature', () => {
    it('is a 4/4 Artifact Creature — Construct', () => {
        const s = makeState({
            battlefield: { player_1: [readyCreature('c1', 'construct_4_4_token')], player_2: [] },
        });
        const c = s.fields.battlefield.player_1!.find(x => x.id === 'c1')!;
        expect(c.types).toEqual(['artifact', 'creature']);
        expect(calculatePower(s, c as Parameters<typeof calculatePower>[1])).toBe(4);
        expect(calculateToughness(s, c as Parameters<typeof calculateToughness>[1])).toBe(4);
    });

    it('can attack for 4', () => {
        let s = makeState({
            activePlayerId: 'player_1', phaseId: 'combat_attackers',
            battlefield: { player_1: [readyCreature('c1', 'construct_4_4_token')], player_2: [] },
        });
        const res = declareAttackers(s, 'player_1', ['c1']);
        expect(res.error).toBeUndefined();
        s = res.state;
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'c1')!.counters!.attacking).toBe(true);
    });
});
