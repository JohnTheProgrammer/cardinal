// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from '../../tests/harness.js';

describe("Agatha's Soul Cauldron — cross-card activated-ability grafting", () => {
    const cauldron = (id: string) => ({ ...mtgCard(id, 'agathas_soul_cauldron'), counters: { tapped: false } }) as MtgCardInstance;
    // A creature card exiled and tagged with a specific Cauldron (the donor pool).
    const donorExiled = (id: string, template: string, cauldronId: string) =>
        ({ ...mtgCard(id, template), counters: { exiledWith: cauldronId } }) as MtgCardInstance;
    // A ready creature carrying a +1/+1 counter — a graft RECIPIENT.
    const withCounter = (id: string, template: string) =>
        ({ ...mtgCard(id, template), counters: { tapped: false, summoningSickness: false, damage: 0, plus1: 1 } }) as MtgCardInstance;

    // ── Clause 3: {T} exile a graveyard card + reflexive +1/+1 ────────────────
    it('{T} exiles a graveyard card (tagged exiledWith); a creature card exiled reflexively puts +1/+1 on target creature you control', () => {
        let s = makeState({
            battlefield: { player_1: [cauldron('cauld'), readyCreature('recip', 'grizzly_bears')], player_2: [] },
            graveyard: { player_1: [mtgCard('corpse', 'llanowar_elves')], player_2: [] },
        });
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'cauld', abilityKey: 'harvest', targets: ['corpse'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // harvest resolves → exile + reflexive stacks + choice
        const exiled = s.fields.exile.player_1!.find(c => c.id === 'corpse');
        expect(exiled?.counters?.exiledWith).toBe('cauld'); // tagged for the donor pool
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'cauld')!.counters!.tapped).toBe(true);

        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'recip' } }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // reflexive grant resolves
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'recip')!.counters!.plus1).toBe(1);
    });

    it('exiling a NONcreature card puts no counter (the reflexive fires only on creature cards)', () => {
        let s = makeState({
            battlefield: { player_1: [cauldron('cauld'), readyCreature('recip', 'grizzly_bears')], player_2: [] },
            graveyard: { player_1: [mtgCard('bolt', 'lightning_bolt')], player_2: [] },
        });
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'cauld', abilityKey: 'harvest', targets: ['bolt'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.exile.player_1!.some(c => c.id === 'bolt')).toBe(true); // still exiled
        expect(s.fields.pending_choices).toHaveLength(0); // no reflexive target choice
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'recip')!.counters!.plus1 ?? 0).toBe(0);
    });

    // ── Clause 2: granted MANA ability (folds into manaOptionsFor) ────────────
    it('a counters-bearing creature you control taps for a granted mana ability (exiled Llanowar → {G})', () => {
        let s = makeState({
            battlefield: { player_1: [cauldron('cauld'), withCounter('y', 'grizzly_bears')], player_2: [] },
            exile: { player_1: [donorExiled('d1', 'llanowar_elves', 'cauld')], player_2: [] },
        });
        const r = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'y', abilityKey: 'graft_llanowar_elves_tap' });
        expect(r.error).toBeUndefined();
        s = r.state;
        expect(s.counters.floating_mana.player_1).toBe('G');
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'y')!.counters!.tapped).toBe(true);
    });

    // ── Clause 2 (non-mana graft) + Clause 1 (any-color) together ─────────────
    it("a counters-bearing creature activates a granted {3}{U} draw (Spectral Sailor), paying with any color (clause 1)", () => {
        let s = makeState({
            floating: { player_1: 'RRRR', player_2: '' }, // 4 red — only clause 1 lets it pay {3}{U}
            battlefield: { player_1: [cauldron('cauld'), withCounter('y', 'grizzly_bears')], player_2: [] },
            exile: { player_1: [donorExiled('d1', 'spectral_sailor', 'cauld')], player_2: [] },
            deck: { player_1: [mtgCard('top', 'island')], player_2: [] },
        });
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'y', abilityKey: 'draw', grantedFrom: 'spectral_sailor', targets: [] });
        expect(r.error).toBeUndefined();
        s = r.state;
        expect(s.counters.floating_mana.player_1).toBe(''); // {3}{U} → {4}, all four red spent
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // the granted draw resolves
        expect(s.fields.hand.player_1!.some(c => c.id === 'top')).toBe(true);
    });

    // ── Clause 2 gates: recipient needs a counter, and a LIVE Cauldron ────────
    it('a creature WITHOUT a +1/+1 counter gets no granted abilities', () => {
        const s = makeState({
            floating: { player_1: 'RRRR', player_2: '' },
            battlefield: { player_1: [cauldron('cauld'), readyCreature('y', 'grizzly_bears')], player_2: [] }, // no counter
            exile: { player_1: [donorExiled('d1', 'spectral_sailor', 'cauld')], player_2: [] },
        });
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'y', abilityKey: 'draw', grantedFrom: 'spectral_sailor', targets: [] }).error)
            .toMatch(/\+1\/\+1 counter/i);
        expect(act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'y', abilityKey: 'graft_llanowar_elves_tap' }).error).toBeDefined();
    });

    it('the graft stops when no live Cauldron controls the exiled donor', () => {
        const s = makeState({
            floating: { player_1: 'RRRR', player_2: '' },
            battlefield: { player_1: [withCounter('y', 'grizzly_bears')], player_2: [] }, // NO Cauldron on the battlefield
            exile: { player_1: [donorExiled('d1', 'spectral_sailor', 'dead_cauldron')], player_2: [] },
        });
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'y', abilityKey: 'draw', grantedFrom: 'spectral_sailor', targets: [] }).error).toBeDefined();
    });

    // ── Clause 1 on an OWN ability, with the negative control ─────────────────
    it("clause 1 lets a creature you control pay a colored ability cost with any color; without a Cauldron it can't", () => {
        const base = (withCauldron: boolean) => {
            const s = makeState({
                floating: { player_1: 'GG', player_2: '' }, // two GREEN — no red
                battlefield: { player_1: [
                    ...(withCauldron ? [cauldron('cauld')] : []),
                    readyCreature('claw', 'hired_claw'),
                ], player_2: [] },
            });
            // Hired Claw's pump gates on an opponent losing life this turn.
            s.counters.life_lost_this_turn = { player_1: 0, player_2: 1 };
            return s;
        };
        // Hired Claw's own {1}{R}: +1/+1 counter — payable with GG only through clause 1.
        expect(act(base(true), 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'claw', abilityKey: 'pump', targets: [] }).error).toBeUndefined();
        expect(act(base(false), 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'claw', abilityKey: 'pump', targets: [] }).error)
            .toMatch(/not enough mana/i);
    });
});
