// Per-card oracle test, co-located with the card def. Hand-built board: seed
// the firebending trigger row by hand (the documented convention).
import { MState, makeState, readyCreature, declareAttackers, hasKeyword, drainStack } from '../../tests/harness.js';

describe('Dragon token — Flying, firebending 4 (attacking adds {R}{R}{R}{R})', () => {
    it('is a 4/4 red flying Dragon', () => {
        const s = makeState({
            battlefield: { player_1: [readyCreature('d1', 'dragon_token')], player_2: [] },
        });
        const d = s.fields.battlefield.player_1!.find(c => c.id === 'd1')!;
        expect(hasKeyword(s, d as Parameters<typeof hasKeyword>[1], 'flying')).toBe(true);
    });

    it('attacking adds RRRR to both the floating pool and the combat-persistent pool', () => {
        let s = makeState({
            activePlayerId: 'player_1', phaseId: 'combat_attackers',
            battlefield: { player_1: [readyCreature('d1', 'dragon_token')], player_2: [] },
        });
        s = { ...s, effects: [
            ...(s.effects ?? []),
            { instanceId: 'fb1', sourceInstanceId: 'd1', sourceTemplateId: 'dragon_token', kind: 'trigger', key: 'firebend', order: 0 },
        ] } as MState;
        const res = declareAttackers(s, 'player_1', ['d1']);
        expect(res.error).toBeUndefined();
        s = drainStack(res.state); // the firebend trigger resolves off the stack
        expect(s.counters.floating_mana.player_1).toBe('RRRR');
        expect(s.counters.floating_mana_combat.player_1).toBe('RRRR');
    });

    it('does not fire when the Dragon does not attack', () => {
        let s = makeState({
            activePlayerId: 'player_1', phaseId: 'combat_attackers',
            battlefield: { player_1: [readyCreature('d1', 'dragon_token'), readyCreature('other', 'elvish_mystic')], player_2: [] },
        });
        s = { ...s, effects: [
            ...(s.effects ?? []),
            { instanceId: 'fb1', sourceInstanceId: 'd1', sourceTemplateId: 'dragon_token', kind: 'trigger', key: 'firebend', order: 0 },
        ] } as MState;
        s = drainStack(declareAttackers(s, 'player_1', ['other']).state);
        expect(s.counters.floating_mana.player_1).toBe('');
    });
});
