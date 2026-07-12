// Per-card oracle test for Solitude.
// "Flash. Lifelink. When this creature enters, exile up to one other target
//  creature. That creature's controller gains life equal to its power.
//  Evoke—Exile a white card from your hand."
import { MState, mtgCard, makeState, readyCreature, act, MtgCardInstance } from '../../tests/harness.js';

describe('Solitude — ETB exile-up-to-one + lifegain, evoke sacrifice', () => {
    const artifact = (id: string, entityId: string) =>
        ({ ...mtgCard(id, entityId), counters: { tapped: false } }) as MtgCardInstance;
    // Resolve everything on the stack, answering order + banish choices.
    const drive = (s: MState, banishTarget: (st: MState) => string | null): MState => {
        for (let i = 0; i < 20; i++) {
            const pc = s.fields.pending_choices[0];
            if (pc) {
                if (pc.entityId === 'order_triggers') {
                    const groups = JSON.parse(pc.counters!.groups as string) as unknown[];
                    s = act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { order: groups.map((_, gi) => gi) } }).state;
                    continue;
                }
                if (pc.entityId === 'solitude_banish') {
                    const r = act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { target: banishTarget(s) } });
                    if (r.error) throw new Error(r.error);
                    s = r.state; continue;
                }
                break;
            }
            if (s.fields.stack.length > 0) {
                const r = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!);
                if (r.error) throw new Error(r.error);
                s = r.state; continue;
            }
            break;
        }
        return s;
    };
    // Pass priority / answer order choices until the banish choice is pending
    // (the ETB trigger must resolve off the stack first, CR 603.3).
    const toBanish = (s: MState): MState => {
        for (let i = 0; i < 20; i++) {
            const pc = s.fields.pending_choices[0];
            if (pc?.entityId === 'solitude_banish') return s;
            if (pc?.entityId === 'order_triggers') {
                const groups = JSON.parse(pc.counters!.groups as string) as unknown[];
                s = act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { order: groups.map((_, gi) => gi) } }).state;
                continue;
            }
            if (s.fields.stack.length > 0) { s = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!).state; continue; }
            break;
        }
        return s;
    };
    const castResolve = (s: MState, cast: Record<string, unknown>) => {
        const r = act(s, 'CAST_SPELL', 'player_1', cast);
        expect(r.error).toBeUndefined();
        let t = act(r.state, 'EXCHANGE_PRIORITY', 'player_1').state;
        t = act(t, 'EXCHANGE_PRIORITY', 'player_2').state; // Solitude resolves onto the battlefield
        return t;
    };

    it('cast for full cost: exile a target creature, its controller gains its power in life', () => {
        let s = makeState({
            floating: { player_1: 'CCCWW', player_2: '' },
            hand: { player_1: [mtgCard('sol', 'solitude')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('bear', 'grizzly_bears')] },
        });
        s = castResolve(s, { cardId: 'sol' });
        s = drive(s, () => 'bear');
        expect(s.fields.exile.player_2!.map(c => c.id)).toContain('bear'); // exiled
        expect(s.counters.health.player_2).toBe(22);                       // controller gained power (2)
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'sol')).toBe(true); // Solitude stays (full cost)
    });

    it('"up to one OTHER" — rejects itself and a non-creature, and can decline', () => {
        let s = makeState({
            floating: { player_1: 'CCCWW', player_2: '' },
            hand: { player_1: [mtgCard('sol', 'solitude')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('bear', 'grizzly_bears'), artifact('ring', 'sol_ring')] },
        });
        s = toBanish(castResolve(s, { cardId: 'sol' }));
        const banish = s.fields.pending_choices.find(c => c.entityId === 'solitude_banish')!;
        expect(banish).toBeDefined();
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'sol' } }).error).toMatch(/other/i);
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'ring' } }).error).toMatch(/not a creature/i);
        const declined = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: null } }); // "up to one"
        expect(declined.error).toBeUndefined();
        expect(declined.state.fields.exile.player_2 ?? []).toHaveLength(0);
        expect(declined.state.counters.health.player_2).toBe(20); // no exile → no lifegain
    });

    it('BATCHED evoke: pitch a white card → both ETB triggers on one entry; exile + lifegain, then self-sacrifice', () => {
        let s = makeState({
            hand: { player_1: [mtgCard('sol', 'solitude'), mtgCard('pitch', 'day_of_judgment')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('sheol', 'sheoldred')] },
        });
        s = castResolve(s, { cardId: 'sol', method: 'evoke', payment: { exileFromHand: ['pitch'] } });
        expect(s.fields.exile.player_1!.map(c => c.id)).toContain('pitch'); // pitch cost paid
        // One PERMANENT_ENTERED, two simultaneous triggers (etb_exile + evoke_sac)
        // → an order choice; drive resolves the batch.
        s = drive(s, () => 'sheol');
        expect(s.fields.exile.player_2!.map(c => c.id)).toContain('sheol'); // exiled
        expect(s.counters.health.player_2).toBe(24);                        // p2 gained Sheoldred's power (4)
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'sol')).toBe(true); // evoke sacrificed Solitude
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'sol')).toBe(false);
    });

    it('totality: entering with no other creature still posts a declinable ETB choice', () => {
        let s = makeState({
            floating: { player_1: 'CCCWW', player_2: '' },
            hand: { player_1: [mtgCard('sol', 'solitude')], player_2: [] },
            battlefield: { player_1: [], player_2: [] },
        });
        s = toBanish(castResolve(s, { cardId: 'sol' }));
        const banish = s.fields.pending_choices.find(c => c.entityId === 'solitude_banish');
        expect(banish).toBeDefined();
        const declined = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: null } });
        expect(declined.error).toBeUndefined();          // decline is always available
        expect(declined.state.fields.pending_choices).toHaveLength(0); // no deadlock
    });
});
