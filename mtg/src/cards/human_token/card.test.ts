// Minted by Adeline, Resplendent Cathar: "create a 1/1 white Human creature
// token that's tapped and attacking that player." Exercised end to end here
// (mirrors adeline/card.test.ts's muster trigger seeding).
import { MState, mtgCard, makeState, readyCreature, act, drainStack, calculatePower, calculateToughness, instanceColors, declareAttackers } from '../../tests/harness.js';

describe('Human token — 1/1 white', () => {
    it("Adeline's muster creates a 1/1 white Human, tapped and attacking, when she attacks", () => {
        let s = makeState({
            phaseId: 'combat_attackers',
            battlefield: { player_1: [readyCreature('ade', 'adeline')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []),
            { instanceId: 'muster_ade_0', sourceInstanceId: 'ade', sourceTemplateId: 'adeline', kind: 'trigger' as const, key: 'muster', order: 0 },
            { instanceId: 'cda_ade', sourceInstanceId: 'ade', sourceTemplateId: 'adeline', kind: 'modifier' as const, key: 'cathar_count', order: 0, targetId: 'ade' },
        ] } as MState;
        s = declareAttackers(s, 'player_1', ['ade']).state;
        s = drainStack(s);
        const human = s.fields.battlefield.player_1!.find(c => c.entityId === 'human_token');
        expect(human).toBeDefined();
        expect(calculatePower(s, human!)).toBe(1);
        expect(calculateToughness(s, human!)).toBe(1);
        expect(instanceColors(human!)).toEqual(['W']);
        expect(human!.counters?.tapped).toBe(true);
        expect(human!.counters?.attacking).toBe(true);
    });
});
