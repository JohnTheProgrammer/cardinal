// Divergence pin: the +2 forces attacking GIDEON, not merely attacking; the
// requirement dies with him (CR 508.1d).
import { mtgCard, makeState, act, declareAttackers, readyCreature, MtgCardInstance } from '../../tests/harness.js';

const tauntRow = (s: ReturnType<typeof makeState>, target: string) => ({
    ...s, effects: [...(s.effects ?? []), {
        instanceId: 'taunt_row', sourceInstanceId: 'bear',
        sourceTemplateId: 'gideon_battle_forged', kind: 'modifier' as const,
        key: 'taunted', order: 0, targetId: 'bear',
        counters: { expiresAfterTurn: s.turnState.turnNumber, forcedAttackTarget: target },
    }],
});

describe('Gideon, Battle-Forged — strictness pins', () => {
    it('the taunted creature must aim at Gideon; free once he leaves', () => {
        let s = makeState({
            activePlayerId: 'player_2', priority: 'player_2', phaseId: 'combat_attackers',
            battlefield: {
                player_1: [{ ...mtgCard('gid', 'gideon_battle_forged'), counters: { loyalty: 4, activations_loyalty: 0 } } as MtgCardInstance],
                player_2: [readyCreature('bear', 'grizzly_bears')],
            },
        });
        s = tauntRow(s, 'gid') as typeof s;
        expect(declareAttackers(s, 'player_2', []).error).toBeTruthy();          // must attack
        expect(declareAttackers(s, 'player_2', ['bear']).error).toBeTruthy();    // must attack GIDEON
        expect(declareAttackers(s, 'player_2', ['bear'], { bear: 'gid' }).error).toBeUndefined();

        let t = makeState({
            activePlayerId: 'player_2', priority: 'player_2', phaseId: 'combat_attackers',
            battlefield: { player_1: [], player_2: [readyCreature('bear', 'grizzly_bears')] },
        });
        t = tauntRow(t, 'gid') as typeof t;
        expect(declareAttackers(t, 'player_2', ['bear']).error).toBeUndefined(); // objective gone — free aim
    });
});
