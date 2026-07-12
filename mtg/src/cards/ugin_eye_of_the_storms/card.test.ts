// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from '../../tests/harness.js';

describe('Ugin, Eye of the Storms', () => {
    const AIM = 'ugin_eye_of_the_storms_aim';
    const EXILE = 'ugin_eye_of_the_storms_exile_colored';
    const TUTOR = 'ugin_eye_of_the_storms_tutor';

    /** Pass priority for both players until the stack drains or a choice/legend
     *  interrupts — bounded, error-checked (the loop discipline rule). */
    function drainStack(state: MState, bound = 12): MState {
        let s = state;
        for (let i = 0; i < bound; i++) {
            if (s.fields.stack.length === 0) return s;
            if (s.fields.pending_choices.length > 0) return s;
            const r1 = act(s, 'EXCHANGE_PRIORITY', 'player_1');
            expect(r1.error).toBeUndefined();
            const r2 = act(r1.state, 'EXCHANGE_PRIORITY', 'player_2');
            expect(r2.error).toBeUndefined();
            s = r2.state;
        }
        return s;
    }

    // ── The "when you cast this spell" cast-rider (exileColoredOnCast) ──────────

    /** player_1 casts Ugin; player_2 has a colored creature + a colorless land.
     *  Returns the state with the aim choice pending. */
    function withUginCast() {
        let s = makeState({
            floating: { player_1: 'WWWWWWW', player_2: '' },
            hand: { player_1: [mtgCard('ugin', 'ugin_eye_of_the_storms')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
            battlefield: { player_1: [], player_2: [
                readyCreature('sailor', 'spectral_sailor'),          // blue → one or more colors
                { ...mtgCard('isl', 'island'), counters: { tapped: false } }, // colorless permanent
            ] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'ugin' });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        return s;
    }

    it('casting Ugin posts the exile aim (the cast-rider is gated on the def flag)', () => {
        const s = withUginCast();
        const aim = s.fields.pending_choices.filter(c => c.entityId === AIM);
        expect(aim).toHaveLength(1);
        expect(aim[0]!.counters!.chooser).toBe('player_1');
        // The would-be exile ability sits on the stack targetsPending until answered.
        expect(s.fields.stack.some(c => c.entityId === EXILE && c.counters?.targetsPending === true)).toBe(true);
    });

    it('a colorless permanent is NOT a legal target (only "one or more colors")', () => {
        const s = withUginCast();
        const aim = s.fields.pending_choices.find(c => c.entityId === AIM)!;
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { choiceId: aim.id, answer: { target: 'isl' } }).error)
            .toMatch(/colorless/i);
    });

    it('"up to one" can DECLINE — the would-be ability leaves the stack, nothing exiled', () => {
        let s = withUginCast();
        const aim = s.fields.pending_choices.find(c => c.entityId === AIM)!;
        const r = act(s, 'SUBMIT_CHOICE', 'player_1', { choiceId: aim.id, answer: { target: null } });
        expect(r.error).toBeUndefined();
        s = r.state;
        expect(s.fields.stack.some(c => c.entityId === EXILE)).toBe(false); // pending mint removed
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'sailor')).toBe(true);
    });

    it('targeting the colored creature exiles it on resolution', () => {
        let s = withUginCast();
        const aim = s.fields.pending_choices.find(c => c.entityId === AIM)!;
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { choiceId: aim.id, answer: { target: 'sailor' } }).state;
        s = drainStack(s);
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'sailor')).toBe(false);
        expect(s.fields.exile.player_2!.some(c => c.id === 'sailor')).toBe(true);
    });

    // Put a real Ugin on the battlefield by CASTING it (so its printed trigger
    // registers — a directly-placed permanent's triggers never fire); its own
    // cast-rider aim is declined on the way in.
    function uginOnBattlefield(p2: MtgCardInstance[], extraHand: MtgCardInstance[] = [], deck: MtgCardInstance[] = []) {
        let s = makeState({
            floating: { player_1: 'RRRRRRRRRRRRRRRRRRRR', player_2: '' }, // enough for Ugin + a second spell
            hand: { player_1: [mtgCard('ugin', 'ugin_eye_of_the_storms'), ...extraHand], player_2: [] },
            deck: { player_1: deck, player_2: [] },
            battlefield: { player_1: [], player_2: p2 },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'ugin' }).state;
        const aim = s.fields.pending_choices.find(c => c.entityId === AIM); // the cast-rider
        if (aim) s = act(s, 'SUBMIT_CHOICE', 'player_1', { choiceId: aim.id, answer: { target: null } }).state;
        s = drainStack(s); // Ugin resolves → enters → trigger registers
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'ugin')).toBe(true);
        return s;
    }

    // ── BATCHED: two exile triggers off ONE cast event ─────────────────────────
    // Legend rule forbids two Ugins on the battlefield, but a battlefield Ugin
    // plus a just-cast Ugin (still on the stack — no legend violation) fire TWO
    // exile abilities on ONE SPELL_CAST: the cast-rider AND the "whenever you
    // cast a colorless spell" trigger. Distinct uniqs → no seq collision; the
    // two FIFO aim choices stamp their FIFO-minted abilities.
    it('BATCHED: a battlefield Ugin + a cast Ugin post two aims on one cast; both colored perms exile', () => {
        let s = uginOnBattlefield(
            [readyCreature('sailor1', 'spectral_sailor'), readyCreature('sailor2', 'spectral_sailor')],
            [mtgCard('uginB', 'ugin_eye_of_the_storms')],
        );
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'uginB' }).state;

        const aims = s.fields.pending_choices.filter(c => c.entityId === AIM);
        expect(aims).toHaveLength(2); // cast-rider (uginB) + battlefield colorless-cast trigger (ugin)
        expect(s.fields.stack.filter(c => c.entityId === EXILE && c.counters?.targetsPending === true)).toHaveLength(2);

        s = act(s, 'SUBMIT_CHOICE', 'player_1', { choiceId: aims[0]!.id, answer: { target: 'sailor1' } }).state;
        // the second aim is now the only pending choice
        const aim2 = s.fields.pending_choices.find(c => c.entityId === AIM)!;
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { choiceId: aim2.id, answer: { target: 'sailor2' } }).state;

        s = drainStack(s);
        expect(s.fields.exile.player_2!.map(c => c.id).sort()).toEqual(['sailor1', 'sailor2']);
        expect(s.fields.battlefield.player_2 ?? []).toHaveLength(0);
    });

    // ── The battlefield "whenever you cast a colorless spell" trigger ──────────

    it('a colorless spell cast under Ugin fires the exile; a COLORED spell does not', () => {
        const p2 = () => [
            readyCreature('sailor1', 'spectral_sailor'), // colored
            readyCreature('sailor2', 'spectral_sailor'), // colored (two available)
            { ...mtgCard('isl', 'island'), counters: { tapped: false } }, // colorless
        ];

        // Colorless spell (Sol Ring) → fires. Colorless permanent still illegal;
        // the chosen colored one is exiled, the other colored one survives.
        let s = uginOnBattlefield(p2(), [mtgCard('sol', 'sol_ring')]);
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'sol' }).state;
        const aim = s.fields.pending_choices.find(c => c.entityId === AIM);
        expect(aim).toBeDefined();
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { choiceId: aim!.id, answer: { target: 'isl' } }).error)
            .toMatch(/colorless/i);
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { choiceId: aim!.id, answer: { target: 'sailor1' } }).state;
        s = drainStack(s);
        expect(s.fields.exile.player_2!.some(c => c.id === 'sailor1')).toBe(true);
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'sailor2')).toBe(true);

        // Colored spell (Lightning Strike) → the trigger declines to fire.
        let t = uginOnBattlefield(p2(), [mtgCard('ls', 'lightning_strike')]);
        t = act(t, 'CAST_SPELL', 'player_1', { cardId: 'ls', targets: ['sailor1'] }).state;
        expect(t.fields.pending_choices.some(c => c.entityId === AIM)).toBe(false);
    });

    // ── Loyalty abilities ──────────────────────────────────────────────────────

    const withUginWalker = (loyalty: number, extra: Partial<Parameters<typeof makeState>[0]> = {}) => makeState({
        battlefield: { player_1: [{ ...mtgCard('ugin', 'ugin_eye_of_the_storms'), counters: { loyalty, activations_loyalty: 0 } }], player_2: [] },
        ...extra,
    });
    const ugin = (s: MState) => s.fields.battlefield.player_1!.find(c => c.id === 'ugin')!;

    it('+2: you gain 3 life and draw a card', () => {
        let s = withUginWalker(7, { deck: { player_1: [mtgCard('d1', 'island')], player_2: [] }, health: { player_1: 20, player_2: 20 } });
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'ugin', abilityKey: 'insight' }).state;
        expect(ugin(s).counters!.loyalty).toBe(9); // paid up front
        s = drainStack(s);
        expect(s.counters.health.player_1).toBe(23);
        expect(s.fields.hand.player_1!.some(c => c.id === 'd1')).toBe(true);
    });

    it('0: add {C}{C}{C} to your mana pool', () => {
        let s = withUginWalker(7);
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'ugin', abilityKey: 'colorless_mana' }).state;
        s = drainStack(s);
        expect(s.counters.floating_mana.player_1).toBe('CCC');
        expect(ugin(s).counters!.loyalty).toBe(7); // 0 ability
    });

    it('−11: tutor any number of colorless nonland cards → exile → castable for {0}', () => {
        let s = withUginWalker(12, { deck: { player_1: [
            mtgCard('sol1', 'sol_ring'),          // colorless nonland ✓
            mtgCard('sol2', 'sol_ring'),          // colorless nonland ✓
            mtgCard('mtn', 'mountain'),           // land ✗
            mtgCard('ls', 'lightning_strike'),    // colored ✗
        ], player_2: [] } });
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'ugin', abilityKey: 'ultimate' }).state;
        expect(ugin(s).counters!.loyalty).toBe(1); // 12 − 11
        s = drainStack(s);
        const tutor = s.fields.pending_choices.find(c => c.entityId === TUTOR)!;
        expect(tutor).toBeDefined();

        // A land and a colored card are both illegal picks.
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { choiceId: tutor.id, answer: { cardIds: ['mtn'] } }).error).toMatch(/land/i);
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { choiceId: tutor.id, answer: { cardIds: ['ls'] } }).error).toMatch(/colorless/i);

        // Exile both colorless nonland cards.
        const r = act(s, 'SUBMIT_CHOICE', 'player_1', { choiceId: tutor.id, answer: { cardIds: ['sol1', 'sol2'] } });
        expect(r.error).toBeUndefined();
        s = r.state;
        for (const id of ['sol1', 'sol2']) {
            const ex = s.fields.exile.player_1!.find(c => c.id === id);
            expect(ex).toBeDefined();
            expect(ex!.counters!.grantedCastCost).toBe('0');
        }
        expect(s.fields.deck.player_1!.some(c => c.id === 'mtn')).toBe(true); // unpicked cards shuffled back

        // The exiled card really is castable for {0} (no floating mana).
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'sol1', method: 'granted' });
        expect(cast.error).toBeUndefined();
        expect(cast.state.fields.stack.some(c => c.id === 'sol1')).toBe(true);
    });
});
