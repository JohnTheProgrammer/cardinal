// Per-card oracle test, co-located with the card def. Pilot Token has no
// printed oracle of its own (Scryfall token stub) — its stats/text are
// cross-verified against its minting card, shorikai_genesis_engine ("Create
// a 1/1 colorless Pilot creature token with 'This token crews Vehicles as
// though its power were 2 greater.'"). The +2 bonus is a REAL mechanical
// field (`crewBonus`, consumed by the shared `tapCreatures` cost component),
// not just flavor text — verified below by isolating it from raw power.
import { makeState, mtgCard, act, calculatePower, calculateToughness, instanceColors, isCreatureNow, MtgCardInstance } from '../../tests/harness.js';

describe('Pilot token — 1/1 colorless; crews Vehicles as though its power were 2 greater', () => {
    const onField = (id: string, entityId: string, counters: Record<string, unknown> = { tapped: false, summoningSickness: false, damage: 0 }) =>
        ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;

    it('is a vanilla 1/1 colorless creature (base characteristics)', () => {
        const s = makeState({ battlefield: { player_1: [onField('pilot', 'pilot_token')], player_2: [] } });
        const pilot = s.fields.battlefield.player_1!.find(c => c.id === 'pilot')!;
        expect(calculatePower(s, pilot)).toBe(1);
        expect(calculateToughness(s, pilot)).toBe(1);
        expect(instanceColors(pilot)).toEqual([]);
        expect(isCreatureNow(s, pilot)).toBe(true);
    });

    it("the +2 crew bonus is load-bearing: two Pilots (1+2 each = 6) crew a Crew-4 Vehicle that two BARE 1/1s (1+1 = 2) cannot", () => {
        const withBonus = makeState({
            floating: { player_1: '', player_2: '' },
            battlefield: { player_1: [onField('chariot', 'esikas_chariot'), onField('p1', 'pilot_token'), onField('p2', 'pilot_token')], player_2: [] },
        });
        const crewed = act(withBonus, 'ACTIVATE_ABILITY', 'player_1', {
            sourceId: 'chariot', abilityKey: 'crew', payment: { tapCreatures: ['p1', 'p2'] },
        });
        expect(crewed.error).toBeUndefined();
        let cs = act(crewed.state, 'EXCHANGE_PRIORITY', 'player_1').state;
        cs = act(cs, 'EXCHANGE_PRIORITY', 'player_2').state; // crew resolves off the stack
        expect(isCreatureNow(cs, cs.fields.battlefield.player_1!.find(c => c.id === 'chariot')!)).toBe(true);

        const withoutBonus = makeState({
            floating: { player_1: '', player_2: '' },
            battlefield: { player_1: [onField('chariot', 'esikas_chariot'), onField('b1', 'pest_token'), onField('b2', 'pest_token')], player_2: [] },
        });
        const failed = act(withoutBonus, 'ACTIVATE_ABILITY', 'player_1', {
            sourceId: 'chariot', abilityKey: 'crew', payment: { tapCreatures: ['b1', 'b2'] },
        });
        expect(failed.error).toMatch(/less than crew/i); // 1+1 = 2 < 4, no +2 bonus on a plain Pest
    });

    // FLAG (shared/DSL-core, NOT fixable in this card's own file): the
    // Pilot's text says it crews Vehicles specifically, but `crewBonus` is
    // read by the shared `tapCreatures` payment kind (src/dsls/mtg/utils.ts
    // ~line 868) UNCONDITIONALLY — the same cost component backs Saddle
    // (Mounts), which is a different keyword. A Pilot therefore also helps
    // SADDLE a Mount, which real Magic would not allow ("crews VEHICLES").
    // Documented here rather than silently accepted; not fixable from
    // pilot_token/card.ts since the gate would have to live in the shared
    // payment-kind implementation.
    it('FLAG: a Pilot also over-contributes its +2 bonus to Saddle (a Mount cost, not a Vehicle crew) — shared tapCreatures gap', () => {
        const s = makeState({
            floating: { player_1: '', player_2: '' },
            battlefield: { player_1: [onField('bronco', 'caustic_bronco'), onField('pilot', 'pilot_token')], player_2: [] },
        });
        // Saddle 3: a lone Pilot (power 1) should NOT be enough on its own —
        // but with the unconditional +2 bonus it reaches 3 and saddles anyway.
        const saddled = act(s, 'ACTIVATE_ABILITY', 'player_1', {
            sourceId: 'bronco', abilityKey: 'saddle', payment: { tapCreatures: ['pilot'] },
        });
        expect(saddled.error).toBeUndefined(); // demonstrates the gap (real rules: should be rejected)
    });
});
