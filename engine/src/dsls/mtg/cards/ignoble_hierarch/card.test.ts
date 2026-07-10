import { MState, mtgCard, makeState, readyCreature, act, declareAttackers, drainStack, calculatePower } from '../../tests/harness.js';

const exaltedRow = (sourceId: string) =>
    ({ instanceId: `exalted_${sourceId}`, sourceInstanceId: sourceId, sourceTemplateId: 'ignoble_hierarch',
       kind: 'trigger' as const, key: 'exalted', order: 0 });
const withExalted = (s: MState, sourceId: string): MState =>
    ({ ...s, effects: [...(s.effects ?? []), exaltedRow(sourceId)] } as MState);

describe('Ignoble Hierarch', () => {
    it('{T}: Add B, R, or G', () => {
        const s = makeState({ battlefield: { player_1: [readyCreature('ih', 'ignoble_hierarch')], player_2: [] } });
        const r = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'ih', abilityKey: 'r' });
        expect(r.error).toBeUndefined();
        expect(r.state.counters.floating_mana.player_1).toBe('R');
    });

    it('Exalted: a lone attacker gets +1/+1 until end of turn', () => {
        let s = makeState({
            activePlayerId: 'player_1', phaseId: 'combat_attackers',
            battlefield: { player_1: [readyCreature('ih', 'ignoble_hierarch'), readyCreature('bear', 'grizzly_bears')], player_2: [] },
        });
        s = withExalted(s, 'ih');
        s = declareAttackers(s, 'player_1', ['bear']).state; // ih itself does NOT attack
        s = drainStack(s);
        const bear = s.fields.battlefield.player_1!.find(c => c.id === 'bear')!;
        expect(calculatePower(s, bear)).toBe(3); // 2/2 base + exalted
    });

    it('exalted does NOT trigger for a multi-creature attack', () => {
        let s = makeState({
            activePlayerId: 'player_1', phaseId: 'combat_attackers',
            battlefield: { player_1: [readyCreature('ih', 'ignoble_hierarch'), readyCreature('b1', 'grizzly_bears'), readyCreature('b2', 'grizzly_bears')], player_2: [] },
        });
        s = withExalted(s, 'ih');
        s = declareAttackers(s, 'player_1', ['b1', 'b2']).state;
        s = drainStack(s);
        const b1 = s.fields.battlefield.player_1!.find(c => c.id === 'b1')!;
        expect(calculatePower(s, b1)).toBe(2); // no boost, two attackers
    });
});
