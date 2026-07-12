// Per-card oracle test for Galvanic Discharge:
// "Choose target creature or planeswalker. You get {E}{E}{E} (three energy
//  counters), then you may pay any amount of {E}. Galvanic Discharge deals
//  that much damage to that permanent."
import { MState, makeState, mtgCard, readyCreature, act, drainStack } from '../../tests/harness.js';
import { choiceTemplateId } from '../../types.js';

const SPEND = choiceTemplateId('galvanic_discharge', 'spend');

// Resolve the spell off the stack (pass priority both ways) until the spend
// choice is posted or the stack empties. Bounded + error-checked.
const resolveToChoice = (s: MState): MState => {
    for (let i = 0; i < 10; i++) {
        if (s.fields.pending_choices.length > 0) return s;
        if (s.fields.stack.length === 0) return s;
        const r = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!);
        if (r.error) throw new Error(r.error);
        s = r.state;
    }
    return s;
};

const withEnergy = (s: MState, e: Record<string, number>): MState =>
    ({ ...s, counters: { ...s.counters, energy: { ...s.counters.energy, ...e } } });

describe('Galvanic Discharge — energy gain then optional pay-as-damage', () => {
    it('gains 3 energy and deals the amount you pay to the targeted creature', () => {
        let s = makeState({
            floating: { player_1: 'R' },
            hand: { player_1: [mtgCard('gd', 'galvanic_discharge')] },
            battlefield: { player_2: [readyCreature('wurm', 'worldspine_wurm')] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'gd', targets: ['wurm'] });
        expect(cast.error).toBeUndefined();
        s = resolveToChoice(cast.state);
        expect(s.counters.energy.player_1).toBe(3); // {E}{E}{E}
        expect(s.fields.pending_choices[0]?.entityId).toBe(SPEND);

        const pay = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { spend: 3 } });
        expect(pay.error).toBeUndefined();
        s = drainStack(pay.state);
        expect(s.counters.energy.player_1).toBe(0); // paid all 3
        expect(s.fields.battlefield.player_2!.find(c => c.id === 'wurm')!.counters!.damage).toBe(3);
    });

    it('decline arm: paying 0 deals no damage and keeps the energy', () => {
        let s = makeState({
            floating: { player_1: 'R' },
            hand: { player_1: [mtgCard('gd', 'galvanic_discharge')] },
            battlefield: { player_2: [readyCreature('wurm', 'worldspine_wurm')] },
        });
        s = resolveToChoice(act(s, 'CAST_SPELL', 'player_1', { cardId: 'gd', targets: ['wurm'] }).state);
        const pay = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { spend: 0 } });
        expect(pay.error).toBeUndefined();
        s = drainStack(pay.state);
        expect(s.counters.energy.player_1).toBe(3); // energy retained
        expect(s.fields.battlefield.player_2!.find(c => c.id === 'wurm')!.counters?.damage ?? 0).toBe(0);
    });

    it('pre-existing energy is spendable — the gain is a relative add, not a set', () => {
        let s = makeState({
            floating: { player_1: 'R' },
            hand: { player_1: [mtgCard('gd', 'galvanic_discharge')] },
            battlefield: { player_2: [readyCreature('wurm', 'worldspine_wurm')] },
        });
        s = withEnergy(s, { player_1: 2 }); // already had 2
        s = resolveToChoice(act(s, 'CAST_SPELL', 'player_1', { cardId: 'gd', targets: ['wurm'] }).state);
        expect(s.counters.energy.player_1).toBe(5); // 2 + 3, proving add
        const pay = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { spend: 5 } });
        expect(pay.error).toBeUndefined();
        s = drainStack(pay.state);
        expect(s.fields.battlefield.player_2!.find(c => c.id === 'wurm')!.counters!.damage).toBe(5);
        expect(s.counters.energy.player_1).toBe(0);
    });

    it('rejects paying more energy than you have', () => {
        let s = makeState({
            floating: { player_1: 'R' },
            hand: { player_1: [mtgCard('gd', 'galvanic_discharge')] },
            battlefield: { player_2: [readyCreature('wurm', 'worldspine_wurm')] },
        });
        s = resolveToChoice(act(s, 'CAST_SPELL', 'player_1', { cardId: 'gd', targets: ['wurm'] }).state);
        const bad = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { spend: 4 } }); // only 3 energy
        expect(bad.error).toBeDefined();
    });

    it('requires a legal target (creature or planeswalker)', () => {
        const s = makeState({
            floating: { player_1: 'R' },
            hand: { player_1: [mtgCard('gd', 'galvanic_discharge')] },
        });
        const noTarget = act(s, 'CAST_SPELL', 'player_1', { cardId: 'gd', targets: [] });
        expect(noTarget.error).toBeDefined();
    });

    // BATCHED: two Galvanic Discharges resolve as separate energy-gain writers;
    // the cumulative add must reach 6 across the two resolutions (a snapshot
    // absolute-set would clobber the first gain).
    it('BATCHED: two casts accumulate energy across resolutions (relative add holds)', () => {
        let s = makeState({
            floating: { player_1: 'RR' },
            hand: { player_1: [mtgCard('g1', 'galvanic_discharge'), mtgCard('g2', 'galvanic_discharge')] },
            battlefield: { player_2: [readyCreature('wurm', 'worldspine_wurm'), readyCreature('wurm2', 'worldspine_wurm')] },
        });
        // First discharge, decline the pay so energy banks.
        s = resolveToChoice(act(s, 'CAST_SPELL', 'player_1', { cardId: 'g1', targets: ['wurm'] }).state);
        expect(s.counters.energy.player_1).toBe(3);
        s = drainStack(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { spend: 0 } }).state);
        expect(s.counters.energy.player_1).toBe(3);
        // Second discharge banks 3 more onto the existing 3 → 6.
        s = resolveToChoice(act(s, 'CAST_SPELL', 'player_1', { cardId: 'g2', targets: ['wurm2'] }).state);
        expect(s.counters.energy.player_1).toBe(6);
        // Now spend all 6 onto the second target.
        s = drainStack(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { spend: 6 } }).state);
        expect(s.fields.battlefield.player_2!.find(c => c.id === 'wurm2')!.counters!.damage).toBe(6);
        expect(s.counters.energy.player_1).toBe(0);
    });
});
