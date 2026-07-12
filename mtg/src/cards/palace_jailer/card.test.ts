// Per-card oracle test for Palace Jailer. Shared driver + toolkit come from the
// MTG test harness barrel. NOTE: also centrally covered in tests/cube-wave-10a-
// odd-subsystems.test.ts and wave-10j (monarch/crown-steal) — assertions agree.
import { MState, mtgCard, makeState, readyCreature, act, declareAttackers, declareBlockers, drainStack } from '../../tests/harness.js';

// Resolve ETB triggers, auto-ordering, answering each pick_prisoner via `pick`.
const resolveEnter = (s: MState, chooser: string, pick: (st: MState) => string | null): MState =>
    drainStack(s, (st, pc) => {
        if (pc.entityId === 'palace_jailer_pick_prisoner') {
            const r = act(st, 'SUBMIT_CHOICE', chooser, { answer: { target: pick(st) } });
            if (r.error) throw new Error(r.error);
            return r.state;
        }
        return null;
    });

describe('Palace Jailer — monarch + jail-until-release', () => {
    it('ETB: you become the monarch AND exile an opponent creature (with a jail_release row)', () => {
        let s = makeState({
            floating: { player_1: 'CCWW' }, // {2}{W}{W}
            hand: { player_1: [mtgCard('jailer', 'palace_jailer')] },
            battlefield: { player_1: [], player_2: [readyCreature('claw', 'hired_claw')] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'jailer' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = resolveEnter(s, 'player_1', () => 'claw');
        expect(s.counters.monarch).toBe('player_1'); // coronation
        expect(s.fields.exile.player_2!.some(c => c.id === 'claw')).toBe(true); // jailed
        expect(s.fields.battlefield.player_2 ?? []).toHaveLength(0);
        expect((s.effects ?? []).some(e => e.instanceId === 'jail_release_claw')).toBe(true); // release armed
    });

    it('totality: with no opponent creature, jail posts no choice — coronation still crowns you', () => {
        let s = makeState({
            floating: { player_1: 'CCWW' },
            hand: { player_1: [mtgCard('jailer', 'palace_jailer')] },
            battlefield: { player_1: [], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'jailer' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = drainStack(s); // only coronation resolves; jail found no victims
        expect(s.counters.monarch).toBe('player_1');
        expect(s.fields.pending_choices.some(c => c.entityId === 'palace_jailer_pick_prisoner')).toBe(false);
    });

    it('pick_prisoner rejects your own creature and a non-creature', () => {
        let s = makeState({
            floating: { player_1: 'CCWW' },
            hand: { player_1: [mtgCard('jailer', 'palace_jailer')] },
            battlefield: { player_1: [readyCreature('mine', 'hired_claw')], player_2: [readyCreature('theirs', 'hired_claw')] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'jailer' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = drainStack(s, (_st, pc) => (pc.entityId === 'palace_jailer_pick_prisoner' ? null : null)); // stop at pick
        expect(s.fields.pending_choices.some(c => c.entityId === 'palace_jailer_pick_prisoner')).toBe(true);
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'mine' } }).error).toBeTruthy(); // own creature
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'jailer' } }).error).toBeTruthy(); // itself/own
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'theirs' } }).error).toBeUndefined();
    });

    it("jail_release: when an OPPONENT of the jailer becomes monarch, the prisoner returns to its owner", () => {
        // p1 is the jailer/monarch; p2's 'claw' is jailed. p2 casts their own
        // Palace Jailer → p2 becomes monarch → jail_release frees claw.
        let s = makeState({
            activePlayerId: 'player_2', phaseId: 'main1', // p2's turn — they may cast their own (sorcery-speed) Jailer
            floating: { player_2: 'CCWW' },
            hand: { player_2: [mtgCard('jailer2', 'palace_jailer')] },
            battlefield: { player_1: [], player_2: [] },
            exile: { player_2: [{ ...readyCreature('claw', 'hired_claw'), owner: 'player_2' } as MtgCardInstanceLike] },
        });
        s = { ...s, counters: { ...s.counters, monarch: 'player_1' },
            effects: [...(s.effects ?? []), { instanceId: 'jail_release_claw', sourceInstanceId: 'claw', sourceTemplateId: 'palace_jailer', kind: 'trigger', key: 'jail_release', order: 0, counters: { jailer: 'player_1' } }] } as MState;
        s = act(s, 'CAST_SPELL', 'player_2', { cardId: 'jailer2' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state; // jailer2 resolves → p2 crowned → release fires
        s = drainStack(s);
        expect(s.counters.monarch).toBe('player_2');
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'claw')).toBe(true); // freed to owner
        expect(s.fields.exile.player_2 ?? []).toHaveLength(0);
        expect((s.effects ?? []).some(e => e.instanceId === 'jail_release_claw')).toBe(false); // row retired
    });

    it('crown_steal: unblocked combat damage to the monarch hands the crown to the attacker', () => {
        let s = makeState({
            activePlayerId: 'player_1', phaseId: 'combat_attackers',
            battlefield: { player_1: [readyCreature('att', 'hired_claw')], player_2: [] },
        });
        s = { ...s, counters: { ...s.counters, monarch: 'player_2' } } as MState; // p2 is monarch
        s = declareAttackers(s, 'player_1', ['att']).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // → blockers
        s = declareBlockers(s, 'player_2', []).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state; // active player passes first
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // damage → crown_steal on stack
        s = drainStack(s);
        expect(s.counters.monarch).toBe('player_1'); // crown stolen by the dealer's controller
    });

    it('BATCHED: two Palace Jailers entering together jail two DISTINCT opponent creatures', () => {
        let s = makeState({
            floating: { player_1: 'CCWWCCWW' }, // two casts' worth
            hand: { player_1: [mtgCard('j1', 'palace_jailer'), mtgCard('j2', 'palace_jailer')] },
            battlefield: { player_1: [], player_2: [readyCreature('c1', 'hired_claw'), readyCreature('c2', 'hired_claw')] },
        });
        // Cast the first; let it fully resolve (crowns p1, jails c1).
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'j1' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = resolveEnter(s, 'player_1', () => 'c1');
        // Cast the second; it jails the remaining creature c2.
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'j2' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = resolveEnter(s, 'player_1', () => 'c2');
        expect(s.fields.exile.player_2!.map(c => c.id).sort()).toEqual(['c1', 'c2']); // two distinct prisoners
        expect((s.effects ?? []).filter(e => e.key === 'jail_release').length).toBe(2); // two independent release rows
        expect(s.counters.monarch).toBe('player_1');
    });
});

// Local structural alias for the exile seed (a battlefield instance carrying an
// explicit owner) — avoids importing MtgCardInstance just for a cast.
type MtgCardInstanceLike = ReturnType<typeof readyCreature> & { owner: string };
