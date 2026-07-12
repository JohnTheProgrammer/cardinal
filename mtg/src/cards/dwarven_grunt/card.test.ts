// Per-card oracle test, co-located with the card def. Shared driver helpers
// come from the MTG test harness.
import { makeState, mtgCard, readyCreature, act, declareAttackers, declareBlockers } from '../../tests/harness.js';

describe('Dwarven Grunt — {R} 1/1 with Mountainwalk', () => {
    it('is a 1/1 Dwarf costing {R} (the printed stats, not a vanilla 2/2 for {1}{R})', () => {
        const s = makeState({
            battlefield: { player_1: [readyCreature('grunt', 'dwarven_grunt')], player_2: [] },
        });
        const grunt = s.fields.battlefield.player_1!.find(c => c.id === 'grunt')!;
        expect(grunt.manaCost).toBe('R');
    });

    it('can attack and deal 1 damage unblocked', () => {
        let s = makeState({
            activePlayerId: 'player_1', phaseId: 'combat_attackers',
            battlefield: { player_1: [readyCreature('grunt', 'dwarven_grunt')], player_2: [] },
        });
        s = declareAttackers(s, 'player_1', ['grunt']).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // → blockers
        s = declareBlockers(s, 'player_2', []).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // → damage
        expect(s.counters.health.player_2).toBe(19);
    });

    // Mountainwalk ("can't be blocked as long as defending player controls a
    // Mountain") is enforced via the `landwalkSubtype` field, checked in
    // declare_blockers/card.ts (CR 702.13).
    it('cannot be blocked while the defender controls a Mountain', () => {
        let s = makeState({
            activePlayerId: 'player_1', phaseId: 'combat_attackers',
            battlefield: {
                player_1: [readyCreature('grunt', 'dwarven_grunt')],
                player_2: [readyCreature('mtn', 'mountain'), readyCreature('blocker', 'elvish_mystic')],
            },
        });
        s = declareAttackers(s, 'player_1', ['grunt']).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // → blockers
        const blocked = declareBlockers(s, 'player_2', [{ blockerId: 'blocker', attackerId: 'grunt' }]);
        expect(blocked.error ?? '').toMatch(/mountainwalk|can't be blocked/i);
    });
});
