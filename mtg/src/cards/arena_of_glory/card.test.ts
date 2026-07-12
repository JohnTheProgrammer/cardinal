import { MState, mtgCard, makeState, act, declareAttackers, hasKeyword } from '../../tests/harness.js';

describe('Arena of Glory — conditional tapped entry, plain {T}: R, and the exert haste rider', () => {
    it('enters tapped without a Mountain, untapped with one', () => {
        let s = makeState({ hand: { player_1: [mtgCard('a1', 'arena_of_glory')], player_2: [] } });
        s = act(s, 'PLAY_LAND', 'player_1', { cardId: 'a1' }).state;
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'a1')!.counters?.tapped).toBe(true);

        let t = makeState({
            hand: { player_1: [mtgCard('a2', 'arena_of_glory')], player_2: [] },
            battlefield: { player_1: [{ ...mtgCard('mtn', 'mountain'), counters: { tapped: false } }], player_2: [] },
        });
        t = act(t, 'PLAY_LAND', 'player_1', { cardId: 'a2' }).state;
        expect(t.fields.battlefield.player_1!.find(c => c.id === 'a2')!.counters?.tapped).toBe(false);
    });

    it('taps for a plain {R}', () => {
        const s = makeState({ battlefield: { player_1: [{ ...mtgCard('a1', 'arena_of_glory'), counters: { tapped: false } }], player_2: [] } });
        const res = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'a1' });
        expect(res.error).toBeUndefined();
        expect(res.state.counters.floating_mana.player_1).toBe('R');
    });

    it('exert: {R},{T}: Add {R}{R}; a creature cast off it gains haste until end of turn', () => {
        let s = makeState({
            floating: { player_1: 'R', player_2: '' },
            hand: { player_1: [mtgCard('claw', 'hired_claw')], player_2: [] },
            battlefield: { player_1: [{ ...mtgCard('a1', 'arena_of_glory'), counters: { tapped: false } }], player_2: [] },
        });
        const res = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'a1', abilityKey: 'exert' });
        expect(res.error).toBeUndefined();
        s = res.state;
        expect(s.counters.floating_mana_haste.player_1).toBe('RR');
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'a1')!.counters?.tapped).toBe(true);
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'claw' });
        expect(cast.error).toBeUndefined();
        s = act(cast.state, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves
        const claw = s.fields.battlefield.player_1!.find(c => c.id === 'claw')!;
        expect(claw.counters?.summoningSickness).toBe(true); // still sick…
        expect(hasKeyword(s, claw, 'haste')).toBe(true); // …but granted haste
        // …so it can attack the very turn it entered.
        s = { ...s, turnState: { ...s.turnState, phaseId: 'combat_attackers' } } as MState;
        const attack = declareAttackers(s, 'player_1', ['claw']);
        expect(attack.error).toBeUndefined();
    });
});
