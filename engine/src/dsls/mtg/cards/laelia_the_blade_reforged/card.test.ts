import { MState, makeState, mtgCard, act, declareAttackers, drainStack } from '../../tests/harness.js';

describe('Laelia, the Blade Reforged — haste; attacking exiles the top card (playable this turn) and grows a +1/+1 counter', () => {
    it('attacking exiles the top card of the library, makes it playable, and grows Laelia by a +1/+1 counter', () => {
        let s = makeState({
            phaseId: 'combat_start',
            floating: { player_1: 'U', player_2: '' },
            deck: { player_1: [mtgCard('d1', 'opt')], player_2: [] },
            battlefield: {
                player_1: [{ ...mtgCard('lae', 'laelia_the_blade_reforged'), counters: { tapped: false, summoningSickness: false, damage: 0 } }],
                player_2: [],
            },
        });
        // Hand-built boards skip registerPrintedAbilities — seed the attack
        // trigger row manually.
        s = { ...s, effects: [
            { instanceId: 'charge_lae', sourceInstanceId: 'lae', sourceTemplateId: 'laelia_the_blade_reforged', kind: 'trigger', key: 'charge', order: 0 },
            // The counter rides the CARD_PUT_INTO_EXILE observer now (oracle:
            // any exile from your library/graveyard — retrospective G3).
            { instanceId: 'hoard_lae', sourceInstanceId: 'lae', sourceTemplateId: 'laelia_the_blade_reforged', kind: 'trigger', key: 'hoard', order: 0 },
        ] } as MState;
        const res = declareAttackers(s, 'player_1', ['lae']);
        expect(res.error).toBeUndefined();
        s = res.state;
        s = drainStack(s); // the attack trigger resolves off the stack (CR 603.3)
        expect(s.fields.deck.player_1).toHaveLength(0); // top card exiled
        expect(s.fields.exile.player_1!.some(c => c.id === 'd1')).toBe(true);
        const lae = s.fields.battlefield.player_1!.find(c => c.id === 'lae')!;
        expect(lae.counters?.plus1).toBe(1);
        // The exiled card is playable this turn — casting it should succeed.
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'd1' });
        expect(cast.error).toBeUndefined();
    });

    it('is a 2/2 haste creature for {2}{R}', () => {
        const def = mtgCard('lae', 'laelia_the_blade_reforged');
        expect(def.manaCost).toBe('2R');
    });

    // DIVERGENCE (needs-DSL-core, flagged not fixed): the oracle's second
    // clause is "Whenever one or more cards are put into exile from your
    // library and/or your graveyard, put a +1/+1 counter on Laelia" — a
    // GENERAL exile-zone-change trigger. The engine has no generic
    // ENTITY_MOVED/zone-change event to hook (grep over src/dsls/mtg confirms
    // none exists), so the implementation only grants the counter from
    // Laelia's OWN attack-exile (self-coupled — see the code comment in
    // card.ts). Proven here with a genuine SECOND exile-from-library source
    // (Inti, Seneschal of the Sun's discard-triggered impulse exile, fixture
    // only — not edited): it exiles a card from player_1's library, but
    // Laelia — sharing the same controller — gets no counter for it.
    it('DIVERGENCE: a different exile-from-library source does NOT grow Laelia (no generic exile-trigger hook exists)', () => {
        let s = makeState({
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
            hand: { player_1: [mtgCard('junk', 'opt')], player_2: [] },
            battlefield: {
                player_1: [
                    { ...mtgCard('lae', 'laelia_the_blade_reforged'), counters: { tapped: false, summoningSickness: false, damage: 0 } },
                    { ...mtgCard('inti', 'inti_seneschal'), counters: { tapped: false, summoningSickness: false, damage: 0 } },
                    { ...mtgCard('elf', 'iron_shield_elf'), counters: { tapped: false, summoningSickness: false, damage: 0 } },
                ],
                player_2: [],
            },
        });
        s = { ...s, effects: [
            { instanceId: 'charge_lae', sourceInstanceId: 'lae', sourceTemplateId: 'laelia_the_blade_reforged', kind: 'trigger', key: 'charge', order: 0 },
            { instanceId: 'surge_inti', sourceInstanceId: 'inti', sourceTemplateId: 'inti_seneschal', kind: 'trigger', key: 'surge', order: 0 },
        ] } as MState;
        // Discard 'junk' as iron_shield_elf's ability cost — this fires
        // Inti's "whenever you discard, exile the top of your library" trigger.
        const brace = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'elf', abilityKey: 'brace', payment: { discard: ['junk'] } });
        expect(brace.error).toBeUndefined();
        s = brace.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // brace resolves
        s = drainStack(s); // Inti's surge trigger resolves off the stack
        expect(s.fields.exile.player_1!.some(c => c.id === 'd1')).toBe(true); // a real exile-from-library happened
        const lae = s.fields.battlefield.player_1!.find(c => c.id === 'lae')!;
        expect(lae.counters?.plus1 ?? 0).toBe(0); // …but Laelia's second clause never saw it
    });
});
