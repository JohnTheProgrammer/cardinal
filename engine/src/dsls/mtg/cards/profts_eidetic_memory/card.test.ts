// Per-card oracle test for Proft's Eidetic Memory. ETB: draw + a source-anchored
// "no maximum hand size" permission row. Combat-on-your-turn: if you've drawn
// >1 card this turn, put X = (drawn − 1) +1/+1 counters on a target creature you
// control — X RE-READ at resolution. Covers the draw/permission, the two X data
// points (drawn 3 → +2, drawn 2 → +1) proving X is computed not hardcoded, and
// the "drawn ≤ 1" / "no creature" guards. (Legendary ⇒ a second copy can't
// coexist, so recall can't co-fire in one batch — see findings.)
import { MState, mtgCard, makeState, readyCreature, act, passUntil, calculatePower, calculateToughness, drainStack, MtgCardInstance } from '../../tests/harness.js';

describe("Proft's Eidetic Memory — ETB draw + combat +1/+1 counters", () => {
    // Seed the recall (COMBAT_BEGAN) trigger row for a hand-built board and set
    // cards_drawn_this_turn, then cross into player_1's combat.
    const boardAtCombat = (drawn: number, opts: { withCreature?: boolean } = {}): MState => {
        const withCreature = opts.withCreature ?? true;
        let s = makeState({
            activePlayerId: 'player_1', phaseId: 'main1',
            battlefield: {
                player_1: [mtgCard('prof', 'profts_eidetic_memory'), ...(withCreature ? [readyCreature('bear', 'grizzly_bears')] : [])],
                player_2: [],
            },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
        });
        s = { ...s, counters: { ...s.counters, cards_drawn_this_turn: { player_1: drawn, player_2: 0 } } };
        s = { ...s, effects: [...(s.effects ?? []), { instanceId: 'recall_prof', sourceInstanceId: 'prof', sourceTemplateId: 'profts_eidetic_memory', kind: 'trigger', key: 'recall', order: 0 }] } as MState;
        return passUntil(s, 'combat_start', 'player_1');
    };

    const drainAll = (s: MState): MState => {
        for (let i = 0; i < 40; i++) {
            const pc = s.fields.pending_choices[0];
            if (pc?.entityId === 'order_triggers') {
                const groups = JSON.parse(pc.counters!.groups as string) as unknown[];
                const r = act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { order: groups.map((_, gi) => gi) } });
                if (r.error) throw new Error(r.error); s = r.state; continue;
            }
            if (pc) break;
            if (s.fields.stack.length > 0) {
                const r = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!);
                if (r.error) throw new Error(r.error); s = r.state; continue;
            }
            break;
        }
        return s;
    };

    it('ETB: draws a card and installs the no-maximum-hand-size permission row', () => {
        let s = makeState({
            floating: { player_1: 'UU' }, // {1}{U}
            hand: { player_1: [mtgCard('prof', 'profts_eidetic_memory')] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island')] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'prof' });
        expect(cast.error).toBeUndefined();
        s = drainStack(cast.state);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'prof')).toBe(true);
        expect((s.fields.hand.player_1 || []).some(c => c.id === 'd1')).toBe(true); // ETB draw
        expect((s.effects ?? []).some(e => e.key === 'no_max_hand' && e.targetId === 'player_1' && e.sourceInstanceId === 'prof')).toBe(true);
    });

    it('recall: drawn 3 this turn → +2/+2 (X = drawn − 1) on the chosen creature', () => {
        let s = boardAtCombat(3);
        const aim = s.fields.pending_choices.find(c => c.entityId === 'profts_eidetic_memory_aim')!;
        expect(aim).toBeDefined();
        const r = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'bear' } });
        expect(r.error).toBeUndefined();
        s = drainAll(r.state);
        const bear = s.fields.battlefield.player_1!.find(c => c.id === 'bear')!;
        expect(calculatePower(s, bear)).toBe(4); // 2 + 2
        expect(calculateToughness(s, bear)).toBe(4);
    });

    it('recall: drawn 2 this turn → +1/+1 (proves X tracks cards_drawn, not a constant)', () => {
        let s = boardAtCombat(2);
        const r = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'bear' } });
        expect(r.error).toBeUndefined();
        s = drainAll(r.state);
        const bear = s.fields.battlefield.player_1!.find(c => c.id === 'bear')!;
        expect(calculatePower(s, bear)).toBe(3); // 2 + 1
        expect(calculateToughness(s, bear)).toBe(3);
    });

    it('guard: drawn exactly 1 this turn → recall does not fire (needs MORE than one)', () => {
        const s = boardAtCombat(1);
        expect(s.fields.pending_choices.some(c => c.entityId === 'profts_eidetic_memory_aim')).toBe(false);
        const bear = s.fields.battlefield.player_1!.find(c => c.id === 'bear')!;
        expect(calculatePower(s, bear)).toBe(2); // untouched
    });

    it('guard: no creature to target → recall does not fire even with cards drawn', () => {
        const s = boardAtCombat(4, { withCreature: false });
        expect(s.fields.pending_choices.some(c => c.entityId === 'profts_eidetic_memory_aim')).toBe(false);
    });

    it('validate aim: rejects a target that is not a creature you control', () => {
        const s = boardAtCombat(3);
        expect(s.fields.pending_choices.some(c => c.entityId === 'profts_eidetic_memory_aim')).toBe(true);
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'prof' } }).error).toMatch(/creature you control/i); // prof is an enchantment
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'ghost' } }).error).toMatch(/creature you control/i);
    });
});
