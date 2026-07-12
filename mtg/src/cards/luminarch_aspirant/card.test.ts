// Per-card oracle test for Luminarch Aspirant.
//   "At the beginning of combat on your turn, put a +1/+1 counter on target
//    creature you control." — COMBAT_BEGAN trigger that mints a targeted
//    stacked ability + posts the `bless` target choice.
import { MState, mtgCard, makeState, readyCreature, act, passUntil, drainStack, calculatePower, calculateToughness, MtgCardInstance } from '../../tests/harness.js';

const trigRow = (iid: string, src: string, key: string, order = 0) =>
    ({ instanceId: iid, sourceInstanceId: src, sourceTemplateId: 'luminarch_aspirant', key, kind: 'trigger' as const, order });
const bf = (s: MState, id: string) => s.fields.battlefield.player_1!.find(c => c.id === id)!;

describe('Luminarch Aspirant — combat +1/+1 counter', () => {
    it('at the beginning of combat, puts a +1/+1 counter on a creature you control', () => {
        let s = makeState({
            phaseId: 'main1',
            battlefield: { player_1: [readyCreature('asp', 'luminarch_aspirant'), readyCreature('bear', 'grizzly_bears')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), trigRow('asp1', 'asp', 'aspire')] } as MState;
        s = passUntil(s, 'combat_start', 'player_1'); // COMBAT_BEGAN fires → bless choice posted
        const choice = s.fields.pending_choices.find(c => c.entityId === 'luminarch_aspirant_bless');
        expect(choice).toBeDefined();
        const r = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'bear' } });
        expect(r.error).toBeUndefined();
        s = drainStack(r.state); // the aspire ability resolves off the stack
        expect(bf(s, 'bear').counters!.plus1).toBe(1);
        expect(calculatePower(s, bf(s, 'bear'))).toBe(3); // 2/2 → 3/3
        expect(calculateToughness(s, bf(s, 'bear'))).toBe(3);
    });

    it('totality: with only itself in play, it can target itself', () => {
        let s = makeState({
            phaseId: 'main1',
            battlefield: { player_1: [readyCreature('asp', 'luminarch_aspirant')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), trigRow('asp1', 'asp', 'aspire')] } as MState;
        s = passUntil(s, 'combat_start', 'player_1');
        const r = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'asp' } });
        expect(r.error).toBeUndefined();
        s = drainStack(r.state);
        expect(bf(s, 'asp').counters!.plus1).toBe(1); // 1/1 → 2/2
        expect(calculatePower(s, bf(s, 'asp'))).toBe(2);
    });

    it("does NOT fire on the opponent's combat", () => {
        // Aspirant belongs to player_1; player_2 is the active player.
        let s = makeState({
            activePlayerId: 'player_2', phaseId: 'main1', priority: 'player_2',
            battlefield: { player_1: [readyCreature('asp', 'luminarch_aspirant')], player_2: [readyCreature('bear', 'grizzly_bears')] },
        });
        s = { ...s, effects: [...(s.effects ?? []), trigRow('asp1', 'asp', 'aspire')] } as MState;
        s = passUntil(s, 'combat_start', 'player_2');
        expect(s.fields.pending_choices.some(c => c.entityId === 'luminarch_aspirant_bless')).toBe(false);
    });

    it('BATCHED: two Aspirants fire off ONE COMBAT_BEGAN, minting two distinct abilities/choices', () => {
        // Two trigger rows fire in the same settle pass. The uniq (firing index)
        // on both mintAbilityOnStack and postChoice must give distinct ids —
        // a collision would drop one counter or erase a choice.
        let s = makeState({
            phaseId: 'main1',
            battlefield: { player_1: [
                readyCreature('a1', 'luminarch_aspirant'),
                readyCreature('a2', 'luminarch_aspirant'),
                readyCreature('x', 'grizzly_bears'),
                readyCreature('y', 'grizzly_bears'),
            ], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), trigRow('r1', 'a1', 'aspire', 0), trigRow('r2', 'a2', 'aspire', 1)] } as MState;
        s = passUntil(s, 'combat_start', 'player_1');
        s = drainStack(s); // clear the APNAP order_triggers choice → both bless choices post
        const choices = s.fields.pending_choices.filter(c => c.entityId === 'luminarch_aspirant_bless');
        expect(choices).toHaveLength(2); // two distinct choices, no collision
        // Answer each choice targeting a different creature.
        let r = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'x' } });
        expect(r.error).toBeUndefined();
        r = act(r.state, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'y' } });
        expect(r.error).toBeUndefined();
        s = drainStack(r.state);
        expect(bf(s, 'x').counters!.plus1).toBe(1); // each got exactly one counter
        expect(bf(s, 'y').counters!.plus1).toBe(1);
    });
});
