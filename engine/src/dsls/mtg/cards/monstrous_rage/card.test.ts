// Per-card oracle test: Monstrous Rage — "+2/+0 until end of turn" (temporary)
// AND "create a Monster Role token attached to it" (a PERMANENT enchantment,
// +1/+1 and trample). Both effects land on resolution, but only the pump
// expires at cleanup — the Role persists. Covers that divergence directly.
// NOTE: the real card has no flashback (verified against oracle.json) — only
// the pump + Role token exist on the oracle text, so that's all that's tested.
import { MState, makeState, mtgCard, readyCreature, act, drainStack, calculatePower, calculateToughness, hasKeyword, passUntil } from '../../tests/harness.js';

describe('Monstrous Rage', () => {
    it('pumps +2/+0 and attaches a permanent +1/+1 trample Role; only the pump expires', () => {
        const deck = () => Array.from({ length: 10 }, (_, i) => mtgCard(`d${i}`, 'island'));
        let s = makeState({
            floating: { player_1: 'R' },
            phaseId: 'main1', activePlayerId: 'player_1',
            battlefield: { player_1: [readyCreature('bear', 'grizzly_bears')] },
            hand: { player_1: [mtgCard('mr', 'monstrous_rage')] },
            deck: { player_1: deck(), player_2: deck() },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'mr', targets: ['bear'] });
        expect(cast.error).toBeUndefined();
        s = drainStack(cast.state);

        const bear = (t: MState) => t.fields.battlefield.player_1!.find(c => c.id === 'bear')!;
        expect(calculatePower(s, bear(s))).toBe(5); // 2 base +2 pump +1 role
        expect(calculateToughness(s, bear(s))).toBe(3); // 2 base +0 pump +1 role
        expect(hasKeyword(s, bear(s), 'trample')).toBe(true);
        const role = s.fields.battlefield.player_1!.find(c => c.entityId === 'monster_role');
        expect(role).toBeDefined();
        expect(role!.counters?.attachedTo).toBe('bear');

        // Cross a full turn cycle: p1's main1 -> p2's main1 -> p1's next main1.
        s = passUntil(s, 'main1', 'player_2');
        s = passUntil(s, 'main1', 'player_1');
        expect(calculatePower(s, bear(s))).toBe(3); // pump gone, role's +1/+1 remains
        expect(calculateToughness(s, bear(s))).toBe(3);
        expect(hasKeyword(s, bear(s), 'trample')).toBe(true); // trample still granted by the Role
    });

    it('targets ANY creature, not just your own — no controller restriction in the oracle text', () => {
        let s = makeState({
            floating: { player_1: 'R' },
            hand: { player_1: [mtgCard('mr', 'monstrous_rage')] },
            battlefield: { player_1: [], player_2: [readyCreature('foe', 'grizzly_bears')] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'mr', targets: ['foe'] });
        expect(cast.error).toBeUndefined(); // legal — "Target creature", no "you control"
        s = drainStack(cast.state);
        const foe = s.fields.battlefield.player_2!.find(c => c.id === 'foe')!;
        expect(calculatePower(s, foe)).toBe(5);
        // The Role's controller is whoever cast Monstrous Rage (player_1), even
        // though it's attached to the opponent's creature.
        const role = s.fields.battlefield.player_1!.find(c => c.entityId === 'monster_role');
        expect(role).toBeDefined();
        expect(role!.counters?.attachedTo).toBe('foe');
    });

    it('one-Role-per-host (CR 303.4m): a second Monstrous Rage on the same creature buries the stale Role via SBA, but both pumps stack', () => {
        let s = makeState({
            floating: { player_1: 'RR' },
            hand: { player_1: [mtgCard('mr1', 'monstrous_rage'), mtgCard('mr2', 'monstrous_rage')] },
            battlefield: { player_1: [readyCreature('bear', 'grizzly_bears')] },
        });
        s = drainStack(act(s, 'CAST_SPELL', 'player_1', { cardId: 'mr1', targets: ['bear'] }).state);
        const firstRole = s.fields.battlefield.player_1!.find(c => c.entityId === 'monster_role')!;
        expect(firstRole).toBeDefined();

        s = drainStack(act(s, 'CAST_SPELL', 'player_1', { cardId: 'mr2', targets: ['bear'] }).state);
        const roles = s.fields.battlefield.player_1!.filter(c => c.entityId === 'monster_role');
        expect(roles).toHaveLength(1); // exactly one Role survives (SBA buried the stale one)
        expect(roles[0]!.id).not.toBe(firstRole.id);
        // The stale Role is a token: the uniqueness SBA moves it to the
        // graveyard, then the token-cleanup SBA (CR 704.5d) makes it cease to
        // exist there in the same sweep — so it's gone from EVERY zone, not
        // parked in the graveyard.
        expect(s.fields.graveyard.player_1!.some(c => c.id === firstRole.id)).toBe(false);
        expect(s.fields.battlefield.player_1!.some(c => c.id === firstRole.id)).toBe(false);

        // Both +2/+0 pumps are independent instant-resolution modifiers (not
        // tied to the Role), so they both still apply; only the Role's own
        // +1/+1 is capped at one copy.
        const bear = s.fields.battlefield.player_1!.find(c => c.id === 'bear')!;
        expect(calculatePower(s, bear)).toBe(7); // 2 base + 2 + 2 (two pumps) + 1 (one role)
        expect(calculateToughness(s, bear)).toBe(3); // 2 base + 0 + 0 + 1
    });
});
