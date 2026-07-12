// Per-card oracle test for Bristly Bill, Spine Sower. Verifies the landfall
// +1/+1 choice-poster (target ANY creature) and the {3}{G}{G} counter-doubler,
// against the oracle. Shared driver helpers come from the MTG test harness.
import { MState, makeState, mtgCard, readyCreature, act, drainStack, MtgCardInstance } from '../../tests/harness.js';

describe('Bristly Bill, Spine Sower', () => {
    const onField = (id: string, entityId: string, counters: Record<string, unknown> = { tapped: false, summoningSickness: false, damage: 0 }) =>
        ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;
    const landfallRow = (iid: string, src: string) =>
        ({ instanceId: iid, sourceInstanceId: src, sourceTemplateId: 'bristly_bill', kind: 'trigger' as const, key: 'landfall', order: 0 });
    // Answer any pending Bristly Bill "aim" choice by targeting `target`.
    const aimAt = (target: string) => (s: MState, pc: MtgCardInstance): MState | null =>
        pc.entityId === 'bristly_bill_aim'
            ? act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { target } }).state
            : null;

    it('Landfall: playing a land puts a +1/+1 counter on the chosen creature', () => {
        let s = makeState({
            hand: { player_1: [mtgCard('ld', 'forest')], player_2: [] },
            battlefield: { player_1: [onField('bill', 'bristly_bill'), onField('grow', 'griselbrand')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), landfallRow('lf', 'bill')] } as MState;
        const play = act(s, 'PLAY_LAND', 'player_1', { cardId: 'ld' });
        expect(play.error).toBeUndefined();
        s = drainStack(play.state, aimAt('grow'));
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'grow')!.counters!.plus1).toBe(1);
    });

    it('"target creature" can be an OPPONENT\'s creature (any creature is legal)', () => {
        let s = makeState({
            hand: { player_1: [mtgCard('ld', 'forest')], player_2: [] },
            battlefield: { player_1: [onField('bill', 'bristly_bill')], player_2: [onField('foe', 'griselbrand')] },
        });
        s = { ...s, effects: [...(s.effects ?? []), landfallRow('lf', 'bill')] } as MState;
        s = drainStack(act(s, 'PLAY_LAND', 'player_1', { cardId: 'ld' }).state, aimAt('foe'));
        expect(s.fields.battlefield.player_2!.find(c => c.id === 'foe')!.counters!.plus1).toBe(1);
    });

    it('BATCHED landfall: Bristly Bill + Scythecat Cub both fire on ONE land entry (no clobber)', () => {
        // Bristly Bill is Legendary (only one copy allowed), so the two-source
        // batch pairs its landfall counter-writer with a second landfall source.
        const scytheRow = (iid: string, src: string) =>
            ({ instanceId: iid, sourceInstanceId: src, sourceTemplateId: 'scythecat_cub', kind: 'trigger' as const, key: 'landfall', order: 0 });
        let s = makeState({
            hand: { player_1: [mtgCard('ld', 'forest')], player_2: [] },
            battlefield: { player_1: [onField('bill', 'bristly_bill'), onField('cat', 'scythecat_cub'), onField('t', 'monastery_swiftspear')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), landfallRow('lf', 'bill'), scytheRow('sc', 'cat')] } as MState;
        const play = act(s, 'PLAY_LAND', 'player_1', { cardId: 'ld' });
        expect(play.error).toBeUndefined();
        // Both landfall triggers fire off ONE land entry. Bill aims at 't'; Scythecat aims at itself.
        s = drainStack(play.state, (st, pc) => {
            if (pc.entityId === 'bristly_bill_aim') return act(st, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { target: 't' } }).state;
            if (pc.entityId === 'scythecat_cub_aim') return act(st, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { target: 'cat' } }).state;
            return null;
        });
        expect(s.fields.pending_choices).toHaveLength(0);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 't')!.counters!.plus1).toBe(1);   // Bill's counter
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'cat')!.counters!.plus1).toBe(1); // Scythecat's own
    });

    it('{3}{G}{G}: doubles +1/+1 counters on each creature YOU control (opponents untouched)', () => {
        let s = makeState({
            floating: { player_1: 'CCCGG', player_2: '' },
            battlefield: {
                player_1: [onField('bill', 'bristly_bill'),
                           onField('a', 'monastery_swiftspear', { tapped: false, summoningSickness: false, damage: 0, plus1: 3 }),
                           onField('b', 'monastery_swiftspear', { tapped: false, summoningSickness: false, damage: 0, plus1: 0 })],
                player_2: [onField('foe', 'monastery_swiftspear', { tapped: false, summoningSickness: false, damage: 0, plus1: 5 })],
            },
        });
        const act1 = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'bill', abilityKey: 'cultivate' });
        expect(act1.error).toBeUndefined();
        s = drainStack(act1.state);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'a')!.counters!.plus1).toBe(6); // 3 → 6
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'b')!.counters!.plus1).toBe(0); // 0 stays 0
        expect(s.fields.battlefield.player_2!.find(c => c.id === 'foe')!.counters!.plus1).toBe(5); // opponent untouched
    });

    it('{3}{G}{G} requires the full cost — not enough mana is rejected', () => {
        const s = makeState({
            floating: { player_1: 'CG', player_2: '' }, // only 2 mana
            battlefield: { player_1: [onField('bill', 'bristly_bill')], player_2: [] },
        });
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'bill', abilityKey: 'cultivate' }).error).toBeTruthy();
    });

    it('TRANSFORMED token (batch 9 C): a hatched Incubator is a creature Bill can grow', () => {
        let s = makeState({
            hand: { player_1: [mtgCard('ld', 'forest')] },
            battlefield: { player_1: [
                onField('bill', 'bristly_bill'),
                onField('inc', 'incubator_token', { tapped: false, plus1: 2 }),
                onField('m1', 'forest'), onField('m2', 'forest'),
            ], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), landfallRow('lf', 'bill')] } as MState;
        // {2}: hatch → the token transforms into the 0/0 Phyrexian CREATURE
        const tr = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'inc', abilityKey: 'hatch', targets: [] });
        expect(tr.error).toBeUndefined();
        s = drainStack(tr.state);
        const inc = s.fields.battlefield.player_1!.find(c => c.id === 'inc')!;
        expect(inc.entityId).toBe('phyrexian_token');
        expect(inc.counters!.plus1).toBe(2); // counters survive the transform
        // landfall → aim → the TRANSFORMED TOKEN is a legal, effective target
        s = act(s, 'PLAY_LAND', 'player_1', { cardId: 'ld' }).state;
        s = drainStack(s);
        const aim = s.fields.pending_choices.find(c => c.entityId === 'bristly_bill_aim')!;
        expect(aim).toBeDefined();
        const r = act(s, 'SUBMIT_CHOICE', 'player_1', { choiceId: aim.id, answer: { target: 'inc' } });
        expect(r.error).toBeUndefined();
        s = drainStack(r.state);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'inc')!.counters!.plus1).toBe(3);
    });

    // ─── Dogfood batch 10 regression: Bill wearing his own Lightning Greaves ──
    // (shroud). The aim choice must reject him AT SUBMIT time (CR 115 via the
    // `targeted: true` lift wrap), and a resolution-time fizzle must emit the
    // STACK_FIZZLED semantic event instead of vanishing silently.
    const greavesRow = { instanceId: 'equipped_boost_gr', sourceInstanceId: 'gr', sourceTemplateId: 'lightning_greaves', kind: 'modifier' as const, key: 'equipped_boost', order: 0 };

    it('aim choice REJECTS a shrouded target (Bill equipped with his own Greaves)', () => {
        let s = makeState({
            hand: { player_1: [mtgCard('ld', 'forest')], player_2: [] },
            battlefield: { player_1: [
                onField('bill', 'bristly_bill'),
                onField('gr', 'lightning_greaves', { tapped: false, summoningSickness: false, attachedTo: 'bill', attachedSeq: 1 }),
                onField('other', 'griselbrand'),
            ], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), landfallRow('lf', 'bill'), greavesRow] } as MState;
        const play = act(s, 'PLAY_LAND', 'player_1', { cardId: 'ld' });
        expect(play.error).toBeUndefined();
        s = play.state;
        const pc = s.fields.pending_choices.find(c => c.entityId === 'bristly_bill_aim')!;
        expect(pc).toBeDefined();
        // Bill has shroud from his own equipment — an ILLEGAL target, rejected up front.
        const bad = act(s, 'SUBMIT_CHOICE', 'player_1', { choiceId: pc.id, answer: { target: 'bill' } });
        expect(bad.error).toMatch(/shroud/i);
        // The unshrouded creature is fine and gets the counter.
        s = drainStack(s, aimAt('other'));
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'other')!.counters!.plus1).toBe(1);
    });

    it('a resolution-time shroud fizzle emits STACK_FIZZLED (never silent)', () => {
        // A grow ability already stamped at a target that has since become
        // shrouded (keyword counter): CR 608.2b fizzles it at resolution — and
        // the delta must SAY so.
        const grow = { id: 'g1', entityId: 'bristly_bill_grow', name: 'Bristly Bill, Spine Sower: grow', types: ['ability'],
            counters: { controller: 'player_1', targets: 'v', source: 'bill' } } as MtgCardInstance;
        const s = makeState({
            battlefield: { player_1: [onField('bill', 'bristly_bill'), onField('v', 'griselbrand', { tapped: false, summoningSickness: false, damage: 0, shroudCounter: true })], player_2: [] },
            stack: [grow],
        });
        const p1 = act(s, 'EXCHANGE_PRIORITY', 'player_1');
        expect(p1.error).toBeUndefined();
        const p2 = act(p1.state, 'EXCHANGE_PRIORITY', 'player_2');
        expect(p2.error).toBeUndefined();
        const fizzle = (p2.delta ?? []).find(a => a.type === 'STACK_FIZZLED');
        expect(fizzle).toBeDefined();
        expect((fizzle!.payload as { reason: string }).reason).toMatch(/shroud/i);
        // No counter was placed and the ability left the stack.
        expect(p2.state.fields.battlefield.player_1!.find(c => c.id === 'v')!.counters!.plus1).toBeUndefined();
        expect(p2.state.fields.stack).toHaveLength(0);
    });

});
