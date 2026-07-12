// Per-card oracle test, co-located with the card def.
// Oracle: "When this creature enters, earthbend 1. (Target land you control
// becomes a 0/0 creature with haste that's still a land. Put a +1/+1 counter on
// it. When it dies or is exiled, return it to the battlefield tapped.)
// Whenever you tap a creature for mana, add an additional {G}."
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from '../../tests/harness.js';

const onField = (id: string, entityId: string, counters: Record<string, unknown> = { tapped: false, summoningSickness: false, damage: 0 }) =>
    ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;

/** Cast a Badgermole (paying {1}{G} from float) and earthbend `landId`. */
const castAndEarthbend = (s0: MState, bmoleId: string, landId: string): MState => {
    let s = act(s0, 'CAST_SPELL', 'player_1', { cardId: bmoleId }).state;
    s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
    s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves → ETB earthbend trigger on the stack
    s = drainStack(s);                                  // trigger resolves → earthbend choice pending
    const res = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: landId } });
    if (res.error) throw new Error(res.error);
    return res.state;
};

describe('Badgermole Cub', () => {
    it('static: tapping a creature for mana adds an additional {G}', () => {
        let s = makeState({ battlefield: { player_1: [
            mtgCard('bmole', 'badgermole_cub'), onField('mystic', 'elvish_mystic'),
        ], player_2: [] } });
        s = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'mystic' }).state; // {T}: add {G}
        expect(s.counters.floating_mana.player_1).toBe('GG'); // {G} + the additional {G}
    });

    it('ETB earthbend animates a target land you control into a 0/0 Elemental with haste, still a land (1/1 with the counter)', () => {
        let s = makeState({ floating: { player_1: 'CG', player_2: '' },
            hand: { player_1: [mtgCard('bmole', 'badgermole_cub')], player_2: [] },
            battlefield: { player_1: [onField('land1', 'forest')], player_2: [] } });
        s = castAndEarthbend(s, 'bmole', 'land1');
        const land1 = s.fields.battlefield.player_1!.find(c => c.id === 'land1')!;
        expect(land1.counters!.plus1).toBe(1);
        expect(isCreatureNow(s, land1)).toBe(true);
        expect(currentSubtypes(s, land1)).toContain('Elemental');
        expect(currentTypes(s, land1)).toContain('land');   // still a land
        expect(calculatePower(s, land1)).toBe(1);           // 0/0 + one +1/+1
        expect(calculateToughness(s, land1)).toBe(1);
        expect(hasKeyword(s, land1, 'haste')).toBe(true);
    });

    it('earthbend rejects a non-land target and an opponent-controlled land', () => {
        let s = makeState({ floating: { player_1: 'CG', player_2: '' },
            hand: { player_1: [mtgCard('bmole', 'badgermole_cub')], player_2: [] },
            battlefield: {
                player_1: [onField('land1', 'forest'), readyCreature('dude', 'hired_claw')],
                player_2: [onField('foeland', 'island')],
            } });
        let t = act(s, 'CAST_SPELL', 'player_1', { cardId: 'bmole' }).state;
        t = act(t, 'EXCHANGE_PRIORITY', 'player_1').state;
        t = act(t, 'EXCHANGE_PRIORITY', 'player_2').state;
        t = drainStack(t);
        expect(t.fields.pending_choices[0]!.entityId).toBe('badgermole_cub_earthbend');
        expect(act(t, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'dude' } }).error).toBeTruthy();      // not a land
        expect(act(t, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'foeland' } }).error).toBeTruthy();   // not yours
        const ok = act(t, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'land1' } });
        expect(ok.error).toBeUndefined(); // the legal target resolves
    });

    it('empty-universe (totality): with no land you control, the ETB posts no earthbend choice', () => {
        let s = makeState({ floating: { player_1: 'CG', player_2: '' },
            hand: { player_1: [mtgCard('bmole', 'badgermole_cub')], player_2: [] },
            battlefield: { player_1: [], player_2: [onField('foeland', 'island')] } });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'bmole' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        const res = act(s, 'EXCHANGE_PRIORITY', 'player_2');
        expect(res.error).toBeUndefined();
        s = drainStack(res.state);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'bmole')).toBe(true); // Badgermole resolved
        expect(s.fields.pending_choices.some(c => c.entityId === 'badgermole_cub_earthbend')).toBe(false);
    });

    it('a dying Badgermole does NOT return itself — the return rider rides the earthbended land only', () => {
        // Regression for the `dynamicOnly` fix: the earthbend_return trigger is a
        // TEMPLATE (anchored onto the land by the earthbend choice), so it must
        // NOT auto-register on the Badgermole at entry. A Badgermole that dies
        // stays dead; only its earthbended land gets the return rider.
        let s = makeState({ floating: { player_1: 'CGR', player_2: '' }, // {1}{G} + {R} bolt
            hand: { player_1: [mtgCard('bm', 'badgermole_cub'), mtgCard('bolt', 'lightning_bolt')], player_2: [] },
            battlefield: { player_1: [onField('land1', 'forest')], player_2: [] } });
        s = castAndEarthbend(s, 'bm', 'land1');
        const kill = act(s, 'CAST_SPELL', 'player_1', { cardId: 'bolt', targets: ['bm'] });
        expect(kill.error).toBeUndefined();
        s = drainStack(kill.state);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'bm')).toBe(false); // Badgermole stayed dead
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'bm')).toBe(true);
    });

    it('BATCHED: two earthbended lands die to one damage-to-each spell → both return to the battlefield tapped, as plain lands', () => {
        // Two real earthbends, then Fiery Confluence (1 damage to each creature).
        // Both animated 1/1 lands die in the SAME SBA batch; each earthbend_return
        // rider (bound to its own land, looksBack) fires and returns it tapped.
        // The 2/2 Badgermoles shrug off the single damage and survive.
        let s = makeState({ floating: { player_1: 'CGCGCCRR', player_2: '' }, // 2×{1}{G} + {2}{R}{R}
            hand: { player_1: [mtgCard('bm1', 'badgermole_cub'), mtgCard('bm2', 'badgermole_cub'), mtgCard('fc', 'fiery_confluence')], player_2: [] },
            battlefield: { player_1: [onField('L1', 'forest'), onField('L2', 'forest')], player_2: [] } });
        s = castAndEarthbend(s, 'bm1', 'L1');
        s = castAndEarthbend(s, 'bm2', 'L2');
        expect(isCreatureNow(s, s.fields.battlefield.player_1!.find(c => c.id === 'L1')!)).toBe(true);
        expect(isCreatureNow(s, s.fields.battlefield.player_1!.find(c => c.id === 'L2')!)).toBe(true);

        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'fc', modes: ['burn_creatures', 'burn_opponents', 'burn_opponents'], modeTargets: [null, null, null], targets: [] });
        expect(cast.error).toBeUndefined();
        s = act(cast.state, 'EXCHANGE_PRIORITY', 'player_1').state;
        const res = act(s, 'EXCHANGE_PRIORITY', 'player_2'); // resolves → 1 to each creature → both 1/1 lands die together
        expect(res.error).toBeUndefined();
        s = drainStack(res.state);

        const L1 = s.fields.battlefield.player_1!.find(c => c.id === 'L1');
        const L2 = s.fields.battlefield.player_1!.find(c => c.id === 'L2');
        expect(L1).toBeDefined();
        expect(L2).toBeDefined();
        expect(L1!.counters!.tapped).toBe(true);          // returned tapped
        expect(L2!.counters!.tapped).toBe(true);
        expect(isCreatureNow(s, L1!)).toBe(false);        // fresh objects — no longer animated
        expect(isCreatureNow(s, L2!)).toBe(false);
        expect(s.fields.battlefield.player_1!.filter(c => c.id === 'bm1' || c.id === 'bm2')).toHaveLength(2); // the 2/2s survived the 1 damage
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'L1' || c.id === 'L2')).toBe(false);     // lands did NOT stay dead
    });

    // DIVERGENCE (needs DSL-core) — FAILS BY DESIGN. The oracle's return rider
    // is "return it to the battlefield tapped", unconditionally. Under a DESTROY-
    // based wipe (Day of Judgment) the death and the looksBack re-entry land in
    // ONE settle batch, and the trailing `tapped: true` set is lost — the land
    // returns UNTAPPED. (Under a DAMAGE death the SBA runs in a later settle, so
    // the return composes correctly — see the passing test above.) The card code
    // is oracle-correct (it explicitly sets tapped); the gap is in the shared
    // death-batch / battlefield-entry composition, out of card scope to fix.
    it.failing('DIVERGENCE: an earthbended land destroyed by a wipe still returns TAPPED (fails by design — destroy-path re-entry drops the counter)', () => {
        let s = makeState({ floating: { player_1: 'CGCCWW', player_2: '' }, // {1}{G} + {2}{W}{W}
            hand: { player_1: [mtgCard('bm', 'badgermole_cub'), mtgCard('wrath', 'day_of_judgment')], player_2: [] },
            battlefield: { player_1: [onField('L1', 'forest')], player_2: [] } });
        s = castAndEarthbend(s, 'bm', 'L1');
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'wrath' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        const res = act(s, 'EXCHANGE_PRIORITY', 'player_2');
        expect(res.error).toBeUndefined();
        s = drainStack(res.state);
        const L1 = s.fields.battlefield.player_1!.find(c => c.id === 'L1')!;
        expect(L1).toBeDefined();
        expect(L1.counters!.tapped).toBe(true); // ORACLE: "return it tapped" — currently returns untapped
    });
});
