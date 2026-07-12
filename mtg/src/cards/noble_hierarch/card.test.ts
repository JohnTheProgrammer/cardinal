// Per-card oracle test: Noble Hierarch — {T}: add G/W/U (one of three, not
// any color), plus Exalted (a lone attacker you control gets +1/+1 EOT,
// stacking across multiple Exalted sources).
import { MState, makeState, readyCreature, act, drainStack, declareAttackers, calculatePower, calculateToughness } from '../../tests/harness.js';

describe('Noble Hierarch', () => {
    it('taps for exactly one of G, W, or U per activation (not an arbitrary color)', () => {
        let s = makeState({ battlefield: { player_1: [readyCreature('nh', 'noble_hierarch')], player_2: [] } });
        const g = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'nh', abilityKey: 'g' });
        expect(g.error).toBeUndefined();
        expect(g.state.counters.floating_mana.player_1).toBe('G');
        // Tapped now — the same source can't also produce W or U this turn.
        const w = act(g.state, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'nh', abilityKey: 'w' });
        expect(w.error).toBeDefined();

        // A fresh (untapped) Hierarch can choose W instead of G — confirms it's
        // a real choice among three colors, not a fixed single color.
        let t = makeState({ battlefield: { player_1: [readyCreature('nh2', 'noble_hierarch')], player_2: [] } });
        const w2 = act(t, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'nh2', abilityKey: 'w' });
        expect(w2.error).toBeUndefined();
        expect(w2.state.counters.floating_mana.player_1).toBe('W');

        // U also works on a fresh Hierarch — all three colors are genuinely offered.
        let u = makeState({ battlefield: { player_1: [readyCreature('nh3', 'noble_hierarch')], player_2: [] } });
        const u3 = act(u, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'nh3', abilityKey: 'u' });
        expect(u3.error).toBeUndefined();
        expect(u3.state.counters.floating_mana.player_1).toBe('U');

        // Restricted to exactly those three colors: no B/R/C ability key exists at all.
        let v = makeState({ battlefield: { player_1: [readyCreature('nh4', 'noble_hierarch')], player_2: [] } });
        expect(act(v, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'nh4', abilityKey: 'b' }).error).toBeDefined();
        expect(act(v, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'nh4', abilityKey: 'r' }).error).toBeDefined();
        expect(act(v, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'nh4', abilityKey: 'c' }).error).toBeDefined();
    });

    it('Exalted only fires when exactly one creature attacks alone (two attackers = no buff)', () => {
        let s = makeState({
            phaseId: 'combat_attackers',
            battlefield: {
                player_1: [readyCreature('nh1', 'noble_hierarch'),
                           readyCreature('bear1', 'grizzly_bears'), readyCreature('bear2', 'grizzly_bears')],
                player_2: [],
            },
        });
        // Hand-built boards skip registerPrintedAbilities — seed the Hierarch's
        // exalted trigger row manually (the addTrigger effect shape).
        s = {
            ...s,
            effects: [
                ...(s.effects ?? []),
                { instanceId: 'nh1_exalted', sourceInstanceId: 'nh1', sourceTemplateId: 'noble_hierarch', kind: 'trigger', key: 'exalted', order: 0 },
            ],
        } as MState;

        // Two attackers: exalted must NOT fire for either.
        const twoAttack = declareAttackers(s, 'player_1', ['bear1', 'bear2']);
        expect(twoAttack.error).toBeUndefined();
        const t = drainStack(twoAttack.state);
        expect((t.effects ?? []).some(e => e.key === 'exalted_boost')).toBe(false);
        expect(calculatePower(t, t.fields.battlefield.player_1!.find(c => c.id === 'bear1')!)).toBe(2);

        // One attacker alone: the exalted trigger fires and grants +1/+1 EOT.
        const oneAttack = declareAttackers(s, 'player_1', ['bear1']);
        expect(oneAttack.error).toBeUndefined();
        const u = drainStack(oneAttack.state);
        const boosts = (u.effects ?? []).filter(e => e.key === 'exalted_boost' && e.targetId === 'bear1');
        expect(boosts).toHaveLength(1);
        const boostedBear = u.fields.battlefield.player_1!.find(c => c.id === 'bear1')!;
        expect(calculatePower(u, boostedBear)).toBe(3);
        expect(calculateToughness(u, boostedBear)).toBe(3);
    });

    // TWO creatures with Exalted controlled by the same player both trigger off
    // one lone attacker (batched — two sources, one event) for a cumulative
    // +2/+2. `collectTriggerFirings` calls each `handle` against the SAME
    // snapshot (spec §4.1a), so both read the identical `entity_seq`;
    // `exaltedTrigger` now threads its firing `index` into `registerModifier`'s
    // new `uniq`, so the two `exalted_boost_<target>_<seq>_<index>` rows are
    // distinct and both register.
    it('FLAG: two Exalted sources (two Noble Hierarchs) should both trigger off one lone attacker, cumulative +2/+2', () => {
        let s = makeState({
            phaseId: 'combat_attackers',
            battlefield: {
                player_1: [readyCreature('nh1', 'noble_hierarch'), readyCreature('nh2', 'noble_hierarch'),
                           readyCreature('bear1', 'grizzly_bears')],
                player_2: [],
            },
        });
        s = {
            ...s,
            effects: [
                ...(s.effects ?? []),
                { instanceId: 'nh1_exalted', sourceInstanceId: 'nh1', sourceTemplateId: 'noble_hierarch', kind: 'trigger', key: 'exalted', order: 0 },
                { instanceId: 'nh2_exalted', sourceInstanceId: 'nh2', sourceTemplateId: 'noble_hierarch', kind: 'trigger', key: 'exalted', order: 1 },
            ],
        } as MState;

        const oneAttack = declareAttackers(s, 'player_1', ['bear1']);
        expect(oneAttack.error).toBeUndefined();
        const u = drainStack(oneAttack.state);
        const boosts = (u.effects ?? []).filter(e => e.key === 'exalted_boost' && e.targetId === 'bear1');
        expect(boosts).toHaveLength(2); // currently 0/1 — the second mint throws before it can register
        const boostedBear = u.fields.battlefield.player_1!.find(c => c.id === 'bear1')!;
        expect(calculatePower(u, boostedBear)).toBe(4);
        expect(calculateToughness(u, boostedBear)).toBe(4);
    });
});
