import { makeState, mtgCard, act, readyCreature, drainStack } from '../../tests/harness.js';

describe('Super Shredder', () => {
    it('grows by one when a single other permanent leaves the battlefield, and not from its own death', () => {
        let s = makeState({
            floating: { player_1: 'B1', player_2: 'RR' },
            hand: { player_1: [mtgCard('ss', 'super_shredder')], player_2: [mtgCard('sh1', 'shock')] },
            battlefield: { player_1: [], player_2: [readyCreature('bear', 'grizzly_bears')] },
        });
        // Cast for real so its "another permanent leaves" trigger row registers.
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'ss' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'ss')).toBe(true);
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state; // hand priority to p2 (it reverted to active p1 after ss resolved)

        // p2 Shocks their own bear (2 toughness) to kill it — one OTHER permanent leaves.
        s = act(s, 'CAST_SPELL', 'player_2', { cardId: 'sh1', targets: ['bear'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state; // Shock resolves, bear dies
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // Super Shredder's trigger resolves off the stack
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'bear')).toBe(false);
        const shredder = s.fields.battlefield.player_1!.find(c => c.id === 'ss')!;
        expect(shredder.counters?.plus1).toBe(1);
    });

    // BATCHED (project rule: single-firing tests missed 6/6 historical
    // simultaneity bugs) — two OTHER creatures die in the SAME Damnation
    // resolution; Super Shredder (protected from the wipe by an
    // indestructible counter — CR 122.3, a legitimate hand-built-board
    // shortcut, not a hack) must gain exactly two +1/+1 counters from that
    // one batch, not one.
    it('gains a counter for EACH of two other permanents leaving in the same batch', () => {
        let s = makeState({
            floating: { player_1: 'B1', player_2: '' },
            hand: { player_1: [mtgCard('ss', 'super_shredder'), mtgCard('dmn', 'damnation')], player_2: [] },
            battlefield: { player_1: [], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'ss' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = {
            ...s,
            fields: {
                ...s.fields,
                battlefield: {
                    ...s.fields.battlefield,
                    player_1: s.fields.battlefield.player_1!.map(c => c.id === 'ss'
                        ? { ...c, counters: { ...c.counters, indestructibleCounter: true } } : c),
                    player_2: [readyCreature('o1', 'grizzly_bears'), readyCreature('o2', 'grizzly_bears')],
                },
            },
            counters: { ...s.counters, floating_mana: { ...s.counters.floating_mana, player_1: '11BB' } },
        };
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'dmn' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // Damnation resolves — o1 and o2 die in ONE batch
        // Two simultaneous deaths post an order_triggers choice (two copies of
        // Super Shredder's own trigger firing at once) — drainStack answers it
        // (identity order) and resolves everything left on the stack.
        s = drainStack(s);
        expect(s.fields.battlefield.player_2!).toHaveLength(0);
        const shredder = s.fields.battlefield.player_1!.find(c => c.id === 'ss')!;
        expect(shredder.counters?.plus1).toBe(2); // one per OTHER creature, not one for the whole batch
    });
});
