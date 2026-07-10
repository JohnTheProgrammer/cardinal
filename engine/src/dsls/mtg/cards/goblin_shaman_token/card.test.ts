import { MState, mtgCard, makeState, readyCreature, act, declareAttackers, drainStack } from '../../tests/harness.js';

// A hand-built board never runs registerPrintedAbilities, so the token's
// attack trigger must be seeded as an effect row (mirrors faerie_mastermind).
const triggerRow = (sourceId: string) =>
    ({ instanceId: `loot_march_${sourceId}`, sourceInstanceId: sourceId, sourceTemplateId: 'goblin_shaman_token',
       kind: 'trigger' as const, key: 'loot_march', order: 0 });
const withTrigger = (s: MState, sourceId: string): MState =>
    ({ ...s, effects: [...(s.effects ?? []), triggerRow(sourceId)] } as MState);

describe('Goblin Shaman token — 2/2 red, "Whenever this token attacks, create a Treasure token."', () => {
    it('creates a Treasure token when it attacks', () => {
        let s = makeState({
            activePlayerId: 'player_1', phaseId: 'combat_attackers',
            battlefield: { player_1: [readyCreature('gs', 'goblin_shaman_token')], player_2: [] },
        });
        s = withTrigger(s, 'gs');
        const res = declareAttackers(s, 'player_1', ['gs']);
        expect(res.error).toBeUndefined();
        s = drainStack(res.state);
        expect(s.fields.battlefield.player_1!.some(c => c.entityId === 'treasure_token')).toBe(true);
    });

    it('does NOT create a Treasure when it stays home (no attack, no trigger)', () => {
        let s = makeState({
            activePlayerId: 'player_1', phaseId: 'combat_attackers',
            battlefield: { player_1: [readyCreature('gs', 'goblin_shaman_token'), readyCreature('other', 'grizzly_bears')], player_2: [] },
        });
        s = withTrigger(s, 'gs');
        s = drainStack(declareAttackers(s, 'player_1', ['other']).state); // a different creature attacks
        expect(s.fields.battlefield.player_1!.some(c => c.entityId === 'treasure_token')).toBe(false);
    });
});
