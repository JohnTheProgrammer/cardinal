// Per-card oracle test, co-located with the card def. Reached only via
// transformTo (never cast) — hand-built boards skip registerPrintedAbilities,
// so the envenom trigger row is seeded by hand.
import { MState, makeState, readyCreature, declareAttackers, declareBlockers, act, hasKeyword, drainStack } from '../../tests/harness.js';

describe('Etali, Primal Sickness — trample, indestructible; combat damage to a player gives that many poison counters', () => {
    it('an unblocked hit gives the defending player poison counters equal to the damage', () => {
        let s = makeState({
            activePlayerId: 'player_1', phaseId: 'combat_attackers',
            battlefield: { player_1: [readyCreature('etali', 'etali_primal_sickness')], player_2: [] },
        });
        s = { ...s, effects: [
            ...(s.effects ?? []),
            { instanceId: 'etali_envenom', sourceInstanceId: 'etali', sourceTemplateId: 'etali_primal_sickness', kind: 'trigger', key: 'envenom', order: 0 },
        ] } as MState;
        s = declareAttackers(s, 'player_1', ['etali']).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // → blockers
        s = declareBlockers(s, 'player_2', []).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // → damage step
        s = drainStack(s); // the envenom trigger resolves off the stack
        expect(s.counters.health.player_2).toBe(9); // 20 - 11
        expect(s.counters.poison.player_2).toBe(11);
    });

    it('is trample and indestructible', () => {
        const s = makeState({
            battlefield: { player_1: [readyCreature('etali', 'etali_primal_sickness')], player_2: [] },
        });
        const etali = s.fields.battlefield.player_1!.find(c => c.id === 'etali')!;
        expect(hasKeyword(s, etali as Parameters<typeof hasKeyword>[1], 'trample')).toBe(true);
        expect(hasKeyword(s, etali as Parameters<typeof hasKeyword>[1], 'indestructible')).toBe(true);
    });
});
