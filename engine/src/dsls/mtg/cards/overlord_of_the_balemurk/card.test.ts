// Per-card oracle test for Overlord of the Balemurk. Shared driver + toolkit
// come from the MTG test harness barrel.
import { MState, mtgCard, makeState, readyCreature, act, declareAttackers, drainStack, currentTypes } from '../../tests/harness.js';

const dredgeRow = (src: string, order = 0) =>
    ({ instanceId: `dredge_${src}_${order}`, sourceInstanceId: src, sourceTemplateId: 'overlord_of_the_balemurk', kind: 'trigger', key: 'dredge', order });

// Resolve the dredge trigger(s) off the stack; answer each reclaim choice via
// `pick` (returns the id to reclaim, or null to decline). Bounded.
const resolveDredge = (s: MState, pick: (st: MState) => string | null): MState =>
    drainStack(s, (st, pc) => {
        if (pc.entityId === 'overlord_of_the_balemurk_reclaim') {
            const r = act(st, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { card: pick(st) } });
            if (r.error) throw new Error(r.error);
            return r.state;
        }
        return null;
    });

describe('Overlord of the Balemurk — mill-4 + graveyard reclaim, impending', () => {
    it('ETB (hard cast): mills four, then may return a non-Avatar creature to hand', () => {
        let s = makeState({
            floating: { player_1: 'BBBBB' }, // {3}{B}{B}
            hand: { player_1: [mtgCard('bal', 'overlord_of_the_balemurk')] },
            deck: { player_1: [mtgCard('m0', 'llanowar_elves'), mtgCard('m1', 'island'), mtgCard('m2', 'mountain'), mtgCard('m3', 'forest'), mtgCard('m4', 'island')] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'bal' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves → ETB dredge on stack
        s = resolveDredge(s, () => 'm0'); // reclaim the milled Llanowar Elves
        expect((s.fields.graveyard.player_1 ?? []).length).toBe(3); // 4 milled − 1 reclaimed
        expect(s.fields.hand.player_1!.some(c => c.id === 'm0')).toBe(true);
        expect(s.fields.deck.player_1!).toHaveLength(1); // 5 − 4 milled
    });

    it('reclaim: rejects an Avatar creature and a land; a planeswalker is legal', () => {
        let s = makeState({
            floating: { player_1: 'BBBBB' },
            hand: { player_1: [mtgCard('bal', 'overlord_of_the_balemurk')] },
            // mill an Avatar creature, a land, and a planeswalker.
            deck: { player_1: [mtgCard('av', 'overlord_of_the_mistmoors'), mtgCard('ld', 'island'), mtgCard('pw', 'ajani_nacatl_avenger'), mtgCard('x', 'forest'), mtgCard('y', 'mountain')] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'bal' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = drainStack(s, (_st, pc) => (pc.entityId === 'overlord_of_the_balemurk_reclaim' ? null : null)); // stop at reclaim
        const reclaim = s.fields.pending_choices.find(c => c.entityId === 'overlord_of_the_balemurk_reclaim')!;
        expect(reclaim).toBeDefined();
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'av' } }).error).toMatch(/not a non-Avatar creature/i); // Avatar excluded
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'ld' } }).error).toBeTruthy(); // land excluded
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'pw' } }).error).toBeUndefined(); // planeswalker legal
    });

    it('reclaim may be DECLINED (totality: { card: null } always answerable)', () => {
        let s = makeState({
            floating: { player_1: 'BBBBB' },
            hand: { player_1: [mtgCard('bal', 'overlord_of_the_balemurk')] },
            deck: { player_1: [mtgCard('a', 'island'), mtgCard('b', 'mountain'), mtgCard('c', 'forest'), mtgCard('d', 'island'), mtgCard('e', 'mountain')] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'bal' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = resolveDredge(s, () => null); // decline — no valid target among four lands anyway
        expect((s.fields.graveyard.player_1 ?? []).length).toBe(4); // all four stay milled
        expect(s.fields.hand.player_1 ?? []).toHaveLength(0);
    });

    it('BATCHED: two Balemurks attacking each mill their OWN four — eight distinct cards (no window collision)', () => {
        const lib = ['island', 'mountain', 'forest', 'plains', 'swamp', 'llanowar_elves', 'hired_claw', 'opt'].map((t, i) => mtgCard(`c${i}`, t));
        let s = makeState({
            phaseId: 'combat_attackers',
            deck: { player_1: lib, player_2: [] },
            battlefield: { player_1: [readyCreature('b1', 'overlord_of_the_balemurk'), readyCreature('b2', 'overlord_of_the_balemurk')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), dredgeRow('b1', 0), dredgeRow('b2', 1)] } as MState;
        s = declareAttackers(s, 'player_1', ['b1', 'b2']).state;
        s = resolveDredge(s, () => null); // decline both reclaims
        // Both Overlords must mill FOUR each = eight distinct cards, not four.
        expect((s.fields.graveyard.player_1 ?? []).length).toBe(8);
        expect(new Set((s.fields.graveyard.player_1 ?? []).map(c => c.id)).size).toBe(8);
        expect(s.fields.deck.player_1!).toHaveLength(0);
    });

    it('impending: cast for {1}{B} enters with five time counters and is NOT a creature until they clear', () => {
        let s = makeState({
            floating: { player_1: 'BB' }, // {1}{B}
            hand: { player_1: [mtgCard('bal', 'overlord_of_the_balemurk')] },
            deck: { player_1: [mtgCard('m0', 'island'), mtgCard('m1', 'mountain'), mtgCard('m2', 'forest'), mtgCard('m3', 'plains'), mtgCard('m4', 'swamp')] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'bal', method: 'impending' });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves → enters + impend sets time=5, dredge fires
        s = resolveDredge(s, () => null);
        const bal = s.fields.battlefield.player_1!.find(c => c.id === 'bal')!;
        expect(bal.counters!.time).toBe(5); // five time counters
        expect(currentTypes(s, bal)).not.toContain('creature'); // not a creature while impending
        expect(currentTypes(s, bal)).toContain('enchantment');
    });

    it('tick: on the controller\'s end step one time counter is removed; the last removal makes it a creature', () => {
        // Hand-built with time=1 and the tick + impending_shell rows seeded.
        let s = makeState({
            activePlayerId: 'player_1', phaseId: 'main1',
            battlefield: { player_1: [{ ...readyCreature('bal', 'overlord_of_the_balemurk'), counters: { tapped: false, summoningSickness: false, damage: 0, time: 1, method: 'impending' } }], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []),
            { instanceId: 'tick_bal', sourceInstanceId: 'bal', sourceTemplateId: 'overlord_of_the_balemurk', kind: 'trigger', key: 'tick', order: 0 },
            { instanceId: 'impending_shell_bal', sourceInstanceId: 'bal', sourceTemplateId: 'overlord_of_the_balemurk', kind: 'modifier', key: 'impending_shell', order: 0, targetId: 'bal' },
        ] } as MState;
        const before = s.fields.battlefield.player_1!.find(c => c.id === 'bal')!;
        expect(currentTypes(s, before)).not.toContain('creature'); // time=1 → not a creature
        // Cross to p1's end step so tick fires (bounded).
        for (let i = 0; i < 40; i++) {
            if (s.turnState.phaseId === 'end' && s.turnState.activePlayerId === 'player_1') break;
            const pc = s.fields.pending_choices[0];
            if (pc?.entityId === 'declare_attackers') { s = act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { attackerIds: [] } }).state; continue; }
            if (pc?.entityId === 'declare_blockers') { s = act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { blocks: [] } }).state; continue; }
            const r = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!);
            if (r.error) throw new Error(r.error);
            s = r.state;
        }
        s = drainStack(s); // tick resolves
        const after = s.fields.battlefield.player_1!.find(c => c.id === 'bal')!;
        expect(after.counters!.time).toBe(0); // 1 → 0
        expect(currentTypes(s, after)).toContain('creature'); // last counter gone → a creature now
    });
});
