// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from './harness.js';

describe('Wave 10L: recursion batch', () => {
    const withCounters = (c: MtgCardInstance, extra: Record<string, unknown>) =>
        ({ ...c, counters: { tapped: false, summoningSickness: false, damage: 0, ...extra } }) as MtgCardInstance;
    const resolveStack = (s: MState): MState => {
        for (let i = 0; i < 20 && s.fields.stack.length > 0; i++) {
            const r = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!);
            if (r.error) throw new Error(r.error);
            s = r.state;
        }
        return s;
    };

    // ── Superior Spider-Man (becomeCopyOf variant + graveyard exile) ─────────
    it('Superior Spider-Man enters as a copy of a graveyard creature — 4/4, keeps name, unions types, exiles the card', () => {
        let s = makeState({ floating: { player_1: 'CCUB', player_2: '' }, // {2}{U}{B}
            hand: { player_1: [mtgCard('spider', 'superior_spider_man')], player_2: [] },
            graveyard: { player_1: [mtgCard('corpse', 'worldspine_wurm')], player_2: [] } }); // a 15/15 Wurm
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'spider' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolve → enters → mind_swap posts
        s = resolveStack(s); // the ETB trigger now resolves off the stack (CR 603.3) before posting its choice
        expect(s.fields.pending_choices[0]?.entityId).toBe('superior_spider_man_mind_swap');
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'corpse' } }).state;
        const spider = s.fields.battlefield.player_1!.find(c => c.id === 'spider')!;
        expect(spider.name).toBe('Superior Spider-Man');        // name stays
        expect(spider.entityId).toBe('worldspine_wurm');        // behavior follows the copied template
        expect(calculatePower(s, spider)).toBe(4);              // forced 4/4, NOT 15/15
        expect(calculateToughness(s, spider)).toBe(4);
        const subs = (spider as unknown as { subtypes?: string[] }).subtypes ?? [];
        for (const t of ['Wurm', 'Spider', 'Human', 'Hero']) expect(subs).toContain(t); // union
        expect(s.fields.exile.player_1!.some(c => c.id === 'corpse')).toBe(true);   // "exile that card"
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'corpse')).toBe(false);
        // #7 client layer panel: the ORIGINAL printed identity is retained so the
        // copy's base card can be shown even though entityId now points at the copy.
        expect(spider.counters?.copyOf).toBe('superior_spider_man');
    });

    it('Superior Spider-Man may decline the copy — stays a 4/4 Superior Spider-Man, nothing exiled', () => {
        let s = makeState({ floating: { player_1: 'CCUB', player_2: '' },
            hand: { player_1: [mtgCard('spider', 'superior_spider_man')], player_2: [] },
            graveyard: { player_1: [mtgCard('corpse', 'worldspine_wurm')], player_2: [] } });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'spider' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { decline: true } }).state;
        const spider = s.fields.battlefield.player_1!.find(c => c.id === 'spider')!;
        expect(spider.entityId).toBe('superior_spider_man'); // unchanged
        expect(calculatePower(s, spider)).toBe(4);
        expect(s.fields.exile.player_1!.length).toBe(0);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'corpse')).toBe(true); // still in the graveyard
    });

    // ── Woodfall Primus (persist + targeted ETB destroy) ─────────────────────
    // (all central Woodfall Primus tests removed — provably redundant with
    // src/dsls/mtg/cards/woodfall_primus/card.test.ts, whose BATCHED persist
    // test "dies with no −1/−1 counter → returns with one (5/5), then re-fires
    // its ETB" is strictly stronger than the central single-firing version.)

    // ── Metamorphosis Fanatic (miracle + ETB reanimate with a keyword counter) ─
    it('Miracle: drawing Metamorphosis Fanatic first triggers a reveal, then a cast ability for {1}{B}', () => {
        let s = makeState({ phaseId: 'upkeep',
            deck: { player_1: [mtgCard('meta', 'metamorphosis_fanatic'), mtgCard('x', 'island')], player_2: [mtgCard('y', 'island')] } });
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves upkeep, enters draw step. Draws 'meta'.
        expect(s.fields.pending_choices[0]?.entityId).toBe('miracle_reveal');
        let res = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { reveal: true } });
        if (res.error) throw new Error(`Error during SUBMIT_CHOICE: ${res.error}`);
        s = res.state;
        if (!s.fields.stack.some(c => c.entityId === 'miracle_trigger')) {
            throw new Error(`Stack contents: ${JSON.stringify(s.fields.stack.map(c => ({ id: c.id, entityId: c.entityId })))}`);
        }
        expect(s.fields.stack.some(c => c.entityId === 'miracle_trigger')).toBe(true);
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves trigger
        expect(s.fields.pending_choices[0]?.entityId).toBe('miracle_cast');
        
        s = { ...s, counters: { ...s.counters, floating_mana: { ...s.counters.floating_mana, player_1: 'CB' } } };
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cast: true } }).state;
        
        expect(s.fields.stack.some(c => c.id === 'meta')).toBe(true);
        expect(s.counters.floating_mana.player_1).toBe(''); // {1}{B} paid from CB, not {4}{B}{B}
    });

    // ── Goblin Welder (two-target artifact swap) ─────────────────────────────
    // (both central Goblin Welder tests removed — provably redundant with
    // src/dsls/mtg/cards/goblin_welder/card.test.ts: "welds your own artifact:
    // sacrifices it and returns the graveyard artifact" and "rejects when the
    // graveyard artifact is not in the battlefield artifact's owner's graveyard")

    // ── Gau, Feral Youth (graveyard-leave counter) ───────────────────────────
    const gauRow = (key: string) => ({ instanceId: `${key}_gau`, sourceInstanceId: 'gau', sourceTemplateId: 'gau_feral_youth', kind: 'trigger' as const, key, order: 0 });

    it('Rampage: a card leaving your graveyard this turn makes Gau deal its power to each opponent at end step', () => {
        let s = makeState({ floating: { player_1: 'B', player_2: '' }, phaseId: 'main1',
            hand: { player_1: [mtgCard('rean', 'reanimate')], player_2: [] },
            battlefield: { player_1: [readyCreature('gau', 'gau_feral_youth')], player_2: [] },
            graveyard: { player_1: [mtgCard('corpse', 'gut_true_soul_zealot')], player_2: [] },
            deck: { player_1: [mtgCard('l1', 'island')], player_2: [mtgCard('l2', 'island')] } });
        s = { ...s, effects: [...(s.effects ?? []), gauRow('rampage')] } as MState;
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'rean', targets: ['corpse'] }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // reanimate resolves → corpse LEAVES the graveyard
        expect(s.counters.cards_left_graveyard_this_turn.player_1).toBe(1); // the leave was counted
        s = passUntil(s, 'end', 'player_1'); // end step → Gau's rampage fires
        s = resolveStack(s); // the rampage trigger now resolves off the stack (CR 603.3)
        expect(s.counters.health.player_2).toBe(18); // 2 damage (Gau's power)
    });

    // ── Carnage, Crimson Chaos (targeted reanimate + granted abilities; Mayhem) ─
    // (ETB reanimate/no-target/mustAttack-forced/BATCHED symbiote_sac tests
    // removed — provably redundant with src/dsls/mtg/cards/carnage_crimson_chaos/card.test.ts)
    it('Mayhem: discarding Carnage this turn stamps discardedOnTurn (BATCHED via Faithless Looting) and it becomes castable from the graveyard for {B}{R}', () => {
        let s = makeState({ floating: { player_1: 'RBR', player_2: '' }, // {R} for Looting, {B}{R} held for Mayhem
            hand: { player_1: [mtgCard('loot', 'faithless_looting'), mtgCard('carn', 'carnage_crimson_chaos'), mtgCard('junk', 'shock')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island')], player_2: [] },
            graveyard: { player_1: [mtgCard('bait', 'monastery_swiftspear')], player_2: [] } }); // a reanimation target
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'loot' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // draws 2, posts toss choice
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { discard: ['carn', 'junk'] } }).state; // batch of two discards
        const turn = s.turnState.turnNumber;
        const carnInGy = s.fields.graveyard.player_1!.find(c => c.id === 'carn')!;
        const junkInGy = s.fields.graveyard.player_1!.find(c => c.id === 'junk')!;
        expect(carnInGy.counters!.discardedOnTurn).toBe(turn); // both stamped in the same batch
        expect(junkInGy.counters!.discardedOnTurn).toBe(turn);
        // Cast Carnage from the graveyard for its Mayhem cost, {B}{R}.
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'carn', method: 'mayhem' }).state;
        expect(s.fields.stack.some(c => c.id === 'carn')).toBe(true);
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // Carnage resolves into play
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'carn')).toBe(true);
    });

    // ("Mayhem is unavailable if you did not discard Carnage this turn" central
    // test removed — identical to the co-located card.test.ts assertion.)

    // ── Collective Brutality (escalate — discard per extra mode) ─────────────
    it('BATCHED escalate: choosing two modes (wither + drain) costs one discard and applies both', () => {
        let s = makeState({ floating: { player_1: 'CB', player_2: '' },
            hand: { player_1: [mtgCard('cb', 'collective_brutality'), mtgCard('fuel', 'shock')], player_2: [] },
            battlefield: { player_2: [withCounters(mtgCard('griz', 'griselbrand'), {})], player_1: [] } });
        const cast = act(s, 'CAST_SPELL', 'player_1', {
            cardId: 'cb', targets: ['griz', 'player_2'], options: ['wither', 'drain'],
            optionTargets: { wither: ['griz'], drain: ['player_2'] }, payment: { discard: ['fuel'] },
        });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'fuel')).toBe(true); // escalate discard paid
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        const griz = s.fields.battlefield.player_2!.find(c => c.id === 'griz')!;
        expect(calculatePower(s, griz)).toBe(5);      // 7/7 → 5/5
        expect(calculateToughness(s, griz)).toBe(5);
        expect(s.counters.health.player_2).toBe(18);  // drain
        expect(s.counters.health.player_1).toBe(22);
    });

    // (escalate-enforced and expose central tests removed — provably redundant
    // with src/dsls/mtg/cards/collective_brutality/card.test.ts)

    // ── Six (attack mill-3-take-a-land; permanent retrace during your turn) ──
    // (all three central Six tests removed — provably redundant with
    // src/dsls/mtg/cards/six/card.test.ts)

    // ── Oath of Druids (each-upkeep reveal-until-creature for the player behind) ─
    // (all three central Oath of Druids tests removed — provably redundant with
    // src/dsls/mtg/cards/oath_of_druids/card.test.ts)

    // ── Anger (graveyard-resident static: your creatures have haste) ─────────
    const angerRow = () => ({ instanceId: 'anger_grant_row', sourceInstanceId: 'anger', sourceTemplateId: 'anger', kind: 'modifier' as const, key: 'anger_grant', order: 0, counters: { grantSeq: 1 } });
    const sick = (id: string, entityId: string) => ({ ...mtgCard(id, entityId), counters: { tapped: false, summoningSickness: true, damage: 0 } }) as MtgCardInstance;
    const tappedLand = (id: string, entityId: string) => ({ ...mtgCard(id, entityId), counters: { tapped: false } }) as MtgCardInstance;

    it('Anger in your graveyard + a Mountain grants your creatures haste (both summoning-sick creatures may attack)', () => {
        let s = makeState({ phaseId: 'combat_attackers', activePlayerId: 'player_1',
            battlefield: { player_1: [tappedLand('mtn', 'mountain'), sick('d1', 'griselbrand'), sick('d2', 'hired_claw')], player_2: [] },
            graveyard: { player_1: [mtgCard('anger', 'anger')], player_2: [] } });
        s = { ...s, effects: [...(s.effects ?? []), angerRow()] } as MState;
        expect(hasKeyword(s, s.fields.battlefield.player_1!.find(c => c.id === 'd1')!, 'haste')).toBe(true);
        expect(hasKeyword(s, s.fields.battlefield.player_1!.find(c => c.id === 'd2')!, 'haste')).toBe(true);
        expect(declareAttackers(s, 'player_1', ['d1', 'd2']).error).toBeUndefined();
    });

    it('Anger grants nothing without a Mountain — the creature stays summoning-sick', () => {
        let s = makeState({ phaseId: 'combat_attackers', activePlayerId: 'player_1',
            battlefield: { player_1: [tappedLand('isl', 'island'), sick('d1', 'griselbrand')], player_2: [] }, // Island, not Mountain
            graveyard: { player_1: [mtgCard('anger', 'anger')], player_2: [] } });
        s = { ...s, effects: [...(s.effects ?? []), angerRow()] } as MState;
        expect(hasKeyword(s, s.fields.battlefield.player_1!.find(c => c.id === 'd1')!, 'haste')).toBe(false);
        expect(declareAttackers(s, 'player_1', ['d1']).error).toBeTruthy();
    });

    it('graveyardStatic self-registers Anger\'s grant on settle while it sits in the graveyard', () => {
        let s = makeState({ phaseId: 'main1', activePlayerId: 'player_1', priority: 'player_1',
            battlefield: { player_1: [tappedLand('mtn', 'mountain'), sick('d1', 'griselbrand')], player_2: [] },
            graveyard: { player_1: [mtgCard('anger', 'anger')], player_2: [] },
            deck: { player_1: [mtgCard('d', 'island')], player_2: [mtgCard('d2', 'island')] } });
        expect((s.effects ?? []).some(e => e.key === 'anger_grant')).toBe(false); // not registered yet
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state; // any settle registers it via onStateSettled
        expect((s.effects ?? []).some(e => e.kind === 'modifier' && e.key === 'anger_grant' && e.sourceInstanceId === 'anger')).toBe(true);
        expect(hasKeyword(s, s.fields.battlefield.player_1!.find(c => c.id === 'd1')!, 'haste')).toBe(true);
    });

    it('Anger on the battlefield does not grant haste to your other creatures (the static is graveyard-only)', () => {
        let s = makeState({ phaseId: 'main1', activePlayerId: 'player_1', priority: 'player_1',
            battlefield: { player_1: [tappedLand('mtn', 'mountain'), sick('anger', 'anger'), sick('d1', 'griselbrand')], player_2: [] },
            deck: { player_1: [mtgCard('d', 'island')], player_2: [mtgCard('d2', 'island')] } });
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        expect((s.effects ?? []).some(e => e.key === 'anger_grant')).toBe(false); // graveyardStatic never fires from the battlefield
        expect(hasKeyword(s, s.fields.battlefield.player_1!.find(c => c.id === 'd1')!, 'haste')).toBe(false);
    });
});
