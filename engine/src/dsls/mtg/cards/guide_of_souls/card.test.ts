// Per-card oracle test for Guide of Souls. Two triggers: an ETB-of-another-
// creature payoff (gain 1 life + {E}) and a "whenever you attack" pay-{E}{E}{E}
// reflexive that flies/Angel-buffs an attacker. Hand-built boards skip
// registerPrintedAbilities, so printed trigger rows are seeded by hand and the
// entering creature is cast through the real entry path.
import { MState, mtgCard, makeState, readyCreature, act, drainStack, declareAttackers, MtgCardInstance } from '../../tests/harness.js';

describe('Guide of Souls', () => {
    const usherRow = (id: string) => ({ instanceId: `usher_${id}`, sourceInstanceId: id, sourceTemplateId: 'guide_of_souls',
                                        kind: 'trigger' as const, key: 'usher', order: 0 });
    const ascensionRow = (id: string) => ({ instanceId: `ascension_${id}`, sourceInstanceId: id, sourceTemplateId: 'guide_of_souls',
                                            kind: 'trigger' as const, key: 'ascension', order: 0 });

    it('another creature entering gains you 1 life and an energy counter', () => {
        let s = makeState({
            floating: { player_1: 'GGGG', player_2: '' },
            hand: { player_1: [mtgCard('bear', 'grizzly_bears')], player_2: [] },
            battlefield: { player_1: [readyCreature('guide', 'guide_of_souls')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), usherRow('guide')] } as MState;
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'bear' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // Bear resolves → usher trigger on stack
        s = drainStack(s);
        expect(s.counters.health.player_1).toBe(21);
        expect(s.counters.energy.player_1).toBe(1);
    });

    // BATCHED counter-writer: two Guides, ONE creature enters → both usher
    // triggers fire in one settle pass. Relative counter writes must both land.
    it('two Guides both fire off a single creature entering (batched: +2 life, +2 energy)', () => {
        let s = makeState({
            floating: { player_1: 'GGGG', player_2: '' },
            hand: { player_1: [mtgCard('bear', 'grizzly_bears')], player_2: [] },
            battlefield: { player_1: [readyCreature('g1', 'guide_of_souls'), readyCreature('g2', 'guide_of_souls')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), usherRow('g1'), usherRow('g2')] } as MState;
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'bear' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        const res = act(s, 'EXCHANGE_PRIORITY', 'player_2');
        expect(res.error).toBeUndefined();
        s = drainStack(res.state);
        expect(s.counters.health.player_1).toBe(22);
        expect(s.counters.energy.player_1).toBe(2);
    });

    it('does not fire on its own entry nor on an opponent\'s creature', () => {
        // The Guide itself enters through the real path; a fresh Guide watching
        // has no "another creature" to reward for its own arrival.
        let s = makeState({
            floating: { player_1: 'W', player_2: 'GGGG' },
            hand: { player_1: [mtgCard('guide', 'guide_of_souls')], player_2: [mtgCard('bear', 'grizzly_bears')] },
            battlefield: { player_1: [readyCreature('watch', 'guide_of_souls')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), usherRow('watch')] } as MState;
        // p1 casts a second Guide: 'watch' does NOT reward the arrival of… itself? No — a
        // NEW creature does enter, so it fires once (for the newcomer, not for the newcomer's self).
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'guide' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = drainStack(act(s, 'EXCHANGE_PRIORITY', 'player_2').state);
        expect(s.counters.energy.player_1).toBe(1); // 'watch' fired once for the newcomer
        // Now the opponent's creature enters — the Guide's controller gets nothing.
        const before = s.counters.energy.player_1;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state; // pass to p2
        s = act(s, 'CAST_SPELL', 'player_2', { cardId: 'bear' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = drainStack(act(s, 'EXCHANGE_PRIORITY', 'player_1').state);
        expect(s.counters.energy.player_1).toBe(before); // opponent's creature does not reward you
    });

    it('attacking with ≥3 energy posts the anoint choice; paying {E}{E}{E} flies + Angel-buffs the target', () => {
        let s = makeState({
            phaseId: 'combat_attackers',
            battlefield: { player_1: [readyCreature('guide', 'guide_of_souls'), readyCreature('atk', 'grizzly_bears')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), ascensionRow('guide')],
              counters: { ...s.counters, energy: { player_1: 3, player_2: 0 } } } as MState;
        s = declareAttackers(s, 'player_1', ['guide', 'atk']).state;
        s = drainStack(s);
        const anoint = s.fields.pending_choices.find(c => c.entityId.includes('anoint'));
        expect(anoint).toBeDefined();
        const ans = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'atk' } });
        expect(ans.error).toBeUndefined();
        s = ans.state;
        expect(s.counters.energy.player_1).toBe(0); // paid EEE
        const atk = s.fields.battlefield.player_1!.find(c => c.id === 'atk')!;
        expect(atk.counters!.plus1).toBe(2); // two +1/+1 counters
        // flying + Angel land via a modifier row.
        expect((s.effects ?? []).some(e => e.instanceId?.startsWith('anointed_atk'))).toBe(true);
    });

    it('attacking with ≥3 energy but declining the anoint spends no energy', () => {
        let s = makeState({
            phaseId: 'combat_attackers',
            battlefield: { player_1: [readyCreature('guide', 'guide_of_souls'), readyCreature('atk', 'grizzly_bears')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), ascensionRow('guide')],
              counters: { ...s.counters, energy: { player_1: 5, player_2: 0 } } } as MState;
        s = declareAttackers(s, 'player_1', ['guide', 'atk']).state;
        s = drainStack(s);
        const dec = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: null } });
        expect(dec.error).toBeUndefined();
        expect(dec.state.counters.energy.player_1).toBe(5); // declined → no energy spent
        expect(dec.state.fields.battlefield.player_1!.find(c => c.id === 'atk')!.counters?.plus1 ?? 0).toBe(0);
    });

    it('attacking with fewer than 3 energy never offers the anoint choice', () => {
        let s = makeState({
            phaseId: 'combat_attackers',
            battlefield: { player_1: [readyCreature('guide', 'guide_of_souls'), readyCreature('atk', 'grizzly_bears')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), ascensionRow('guide')],
              counters: { ...s.counters, energy: { player_1: 2, player_2: 0 } } } as MState;
        s = declareAttackers(s, 'player_1', ['guide', 'atk']).state;
        s = drainStack(s);
        expect(s.fields.pending_choices.some(c => c.entityId.includes('anoint'))).toBe(false);
    });

    // BATCHED choice-poster: two Guides attacking fire two ascension triggers off
    // ONE DECLARE_ATTACKERS. They resolve one at a time off the stack (each posts
    // its anoint choice with its firing index, so ids never collide); answering
    // one and re-draining surfaces the next. Both paid → +4 counters, 6 → 0 energy.
    it('two Guides fire two independent anoint choices off one attack (no collision)', () => {
        let s = makeState({
            phaseId: 'combat_attackers',
            battlefield: { player_1: [readyCreature('g1', 'guide_of_souls'), readyCreature('g2', 'guide_of_souls'), readyCreature('atk', 'grizzly_bears')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), ascensionRow('g1'), ascensionRow('g2')],
              counters: { ...s.counters, energy: { player_1: 6, player_2: 0 } } } as MState;
        const dec = declareAttackers(s, 'player_1', ['g1', 'g2', 'atk']);
        expect(dec.error).toBeUndefined();
        s = drainStack(dec.state);
        const seenIds = new Set<string>();
        for (let i = 0; i < 3; i++) {
            const c = s.fields.pending_choices.find(pc => pc.entityId.includes('anoint'));
            if (!c) break;
            seenIds.add(c.id);
            const r = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'atk' } });
            expect(r.error).toBeUndefined();
            s = drainStack(r.state); // re-drain to resolve the second trigger off the stack
        }
        expect(seenIds.size).toBe(2); // two distinct anoint choices — no id collision
        expect(s.counters.energy.player_1).toBe(0); // both paid EEE (6 → 0)
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'atk')!.counters!.plus1).toBe(4); // 2 per anoint
    });
});
