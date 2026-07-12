import { MState, makeState, mtgCard, act, mtgDsl } from '../../tests/harness.js';
import { abilityTemplateId } from '../../types.js';

describe('Marauding Mako — discarding one or more cards adds that many +1/+1 counters; Cycling {2}', () => {
    // DISCARD_CARD is internal-only (never player-dispatchable) — a real
    // discard must be driven through an actual cost/effect. A synthetic
    // "discard two as one cost" ability (established pattern: see
    // graveyard-recast-and-library-top-flags.test.ts) is the only way to
    // exercise mako's `coalesceBatch` clause with a TRUE batch (two
    // DISCARD_CARD siblings in one dispatch, not two separate dispatches) —
    // the load-bearing case CLAUDE.md calls out ("single-firing tests missed
    // 6/6 historical simultaneity bugs").
    beforeAll(() => {
        mtgDsl.cards!.syn_double_discard = {
            id: 'syn_double_discard', name: 'Synthetic Double Discarder', types: ['creature'], power: 1, toughness: 1,
            abilities: {
                purge: {
                    name: 'Synthetic: discard two cards',
                    costComponents: { discard: { count: 2 } },
                    resolveEffect: () => [],
                },
            },
        };
        // The real inline-ability lift (liftInlineAbilities) runs once at
        // module init, before this synthetic card exists — replicate its
        // output by hand for the one field this ability needs.
        mtgDsl.cards![abilityTemplateId('syn_double_discard', 'purge')] = {
            id: abilityTemplateId('syn_double_discard', 'purge'), name: 'Synthetic: discard two cards', types: ['ability'],
            costComponents: { discard: { count: 2 } },
            resolveEffect: () => [],
        };
    });
    afterAll(() => {
        delete mtgDsl.cards!.syn_double_discard;
        delete mtgDsl.cards![abilityTemplateId('syn_double_discard', 'purge')];
    });

    it('discarding two cards in ONE batch adds two counters in a single firing (not zero, not double-fired)', () => {
        let s = makeState({
            hand: { player_1: [mtgCard('h1', 'opt'), mtgCard('h2', 'opt')], player_2: [] },
            battlefield: {
                player_1: [
                    { ...mtgCard('mako', 'marauding_mako'), counters: { tapped: false, summoningSickness: false, damage: 0 } },
                    { ...mtgCard('dd', 'syn_double_discard'), counters: { tapped: false, summoningSickness: false, damage: 0 } },
                ],
                player_2: [],
            },
        });
        // Hand-built boards skip registerPrintedAbilities — seed the discard
        // trigger row manually.
        s = { ...s, effects: [
            { instanceId: 'feed_mako', sourceInstanceId: 'mako', sourceTemplateId: 'marauding_mako', kind: 'trigger', key: 'feed', order: 0 },
        ] } as MState;
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'dd', abilityKey: 'purge', payment: { discard: ['h1', 'h2'] } });
        expect(res.error).toBeUndefined();
        s = res.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // the cost's discards + the ability resolve
        expect(s.fields.hand.player_1).toHaveLength(0);
        const mako = s.fields.battlefield.player_1!.find(c => c.id === 'mako')!;
        expect(mako.counters?.plus1).toBe(2); // ONE +2 firing, not two +1 firings
    });

    it('a discard cost paid via Iron-Shield Elf (a single-card discard) adds exactly one counter', () => {
        let s = makeState({
            hand: { player_1: [mtgCard('h1', 'opt')], player_2: [] },
            battlefield: {
                player_1: [
                    { ...mtgCard('mako', 'marauding_mako'), counters: { tapped: false, summoningSickness: false, damage: 0 } },
                    { ...mtgCard('elf', 'iron_shield_elf'), counters: { tapped: false, summoningSickness: false, damage: 0 } },
                ],
                player_2: [],
            },
        });
        s = { ...s, effects: [
            { instanceId: 'feed_mako', sourceInstanceId: 'mako', sourceTemplateId: 'marauding_mako', kind: 'trigger', key: 'feed', order: 0 },
        ] } as MState;
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'elf', abilityKey: 'brace', payment: { discard: ['h1'] } });
        expect(res.error).toBeUndefined();
        s = res.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        const mako = s.fields.battlefield.player_1!.find(c => c.id === 'mako')!;
        expect(mako.counters?.plus1).toBe(1);
    });

    it('cycles for {2}: discards itself and draws a card', () => {
        let s = makeState({
            floating: { player_1: 'CC', player_2: '' },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
            hand: { player_1: [mtgCard('mako', 'marauding_mako')], player_2: [] },
        });
        s = act(s, 'CYCLE_CARD', 'player_1', { cardId: 'mako' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.hand.player_1!.map(c => c.id)).toEqual(['d1']);
        expect(s.fields.graveyard.player_1!.map(c => c.id)).toEqual(['mako']);
    });
});
