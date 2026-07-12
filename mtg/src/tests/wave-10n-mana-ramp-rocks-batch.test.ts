// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from './harness.js';

describe('Wave 10N: mana, ramp & rocks batch', () => {
    const onField = (id: string, tmpl: string, extra: Record<string, unknown> = {}): MtgCardInstance =>
        ({ ...mtgCard(id, tmpl), counters: { tapped: false, summoningSickness: false, damage: 0, ...extra } }) as MtgCardInstance;
    const resolveStack = (s: MState): MState => {
        for (let i = 0; i < 30 && (s.fields.stack.length > 0 || s.fields.pending_choices.some(c => c.entityId === 'order_triggers')); i++) {
            const pc = s.fields.pending_choices.find(c => c.entityId === 'order_triggers');
            if (pc) {
                const groups = JSON.parse(pc.counters!.groups as string) as unknown[];
                s = act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { order: groups.map((_, gi) => gi) } }).state;
                continue;
            }
            if (s.fields.pending_choices.length > 0) break;
            const r = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!);
            if (r.error) throw new Error(r.error);
            s = r.state;
        }
        return s;
    };

    // ── Nissa, Who Shakes the World ──────────────────────────────────────────
    it('+1 animates a noncreature land into a 0/0 Elemental (3/3 with counters), vigilance + haste, still a land, untapped', () => {
        let s = makeState({ battlefield: { player_1: [
            onField('nissa', 'nissa_who_shakes_the_world', { loyalty: 5 }),
            onField('land1', 'forest', { tapped: true }),
        ], player_2: [] } });
        s = resolveStack(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'nissa', abilityKey: 'terra', targets: ['land1'], payment: {} }).state);
        const land1 = s.fields.battlefield.player_1!.find(c => c.id === 'land1')!;
        expect(land1.counters!.plus1).toBe(3);
        expect(land1.counters!.tapped).toBe(false);        // untapped
        expect(isCreatureNow(s, land1)).toBe(true);
        expect(currentSubtypes(s, land1)).toContain('Elemental');
        expect(currentTypes(s, land1)).toContain('land');   // still a land
        expect(calculatePower(s, land1)).toBe(3);           // 0/0 base + three +1/+1
        expect(calculateToughness(s, land1)).toBe(3);
        expect(hasKeyword(s, land1, 'vigilance')).toBe(true);
        expect(hasKeyword(s, land1, 'haste')).toBe(true);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'nissa')!.counters!.loyalty).toBe(6); // +1
    });

    it('−8 emblem makes your lands indestructible and fetches Forests onto the battlefield tapped', () => {
        let s = makeState({ battlefield: { player_1: [
            onField('nissa', 'nissa_who_shakes_the_world', { loyalty: 8 }),
            onField('home', 'forest'),
        ], player_2: [] },
            deck: { player_1: [mtgCard('f1', 'forest'), mtgCard('f2', 'forest'), mtgCard('bolt', 'lightning_bolt')], player_2: [] } });
        s = resolveStack(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'nissa', abilityKey: 'cataclysm', targets: [], payment: {} }).state);
        // Fetch choice pending — take both Forests (not the bolt).
        expect(s.fields.pending_choices.some(c => c.entityId === 'nissa_who_shakes_the_world_fetch_forests')).toBe(true);
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { cards: ['f1', 'f2'] } }).state;
        const bf = s.fields.battlefield.player_1!;
        expect(bf.filter(c => c.id === 'f1' || c.id === 'f2').every(c => c.counters!.tapped === true)).toBe(true);
        expect(s.fields.command.player_1!.some(c => c.entityId === 'nissa_emblem')).toBe(true);
        expect(hasKeyword(s, bf.find(c => c.id === 'home')!, 'indestructible')).toBe(true); // emblem anthem
        expect(s.fields.deck.player_1!.some(c => c.id === 'bolt')).toBe(true); // bolt stayed
    });

    // ── Vivi Ornitier (dynamic-split, once/turn mana ability + spark trigger) ─
    it('a 0-power Vivi produces nothing; on the opponent\'s turn the ability is unavailable', () => {
        const zero = makeState({ battlefield: { player_1: [onField('vivi', 'vivi_ornitier')], player_2: [] } });
        const r = act(zero, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'vivi', abilityKey: 'surge', uCount: 0 });
        expect(r.error).toBeUndefined();
        expect(r.state.counters.floating_mana.player_1).toBe(''); // power 0 → X=0
        const oppTurn = makeState({ activePlayerId: 'player_2', priority: 'player_1',
            battlefield: { player_1: [onField('vivi', 'vivi_ornitier', { plus1: 2 })], player_2: [] } });
        expect(act(oppTurn, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'vivi', abilityKey: 'surge', uCount: 1 }).error).toBeTruthy();
    });

    it('casting a noncreature spell puts a +1/+1 counter on Vivi and pings each opponent; a creature spell does not', () => {
        let s = makeState({ floating: { player_1: 'RG', player_2: '' },
            battlefield: { player_1: [onField('vivi', 'vivi_ornitier')], player_2: [] },
            hand: { player_1: [mtgCard('bolt', 'lightning_bolt'), mtgCard('mystic', 'elvish_mystic')], player_2: [] } });
        s.effects = [{ instanceId: 'vivi_spark', sourceInstanceId: 'vivi', sourceTemplateId: 'vivi_ornitier', kind: 'trigger', key: 'spark', order: 0 }];
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'bolt', targets: ['player_2'] }).state; // noncreature
        // The spark trigger now sits on the stack ABOVE the bolt (CR 603.3) —
        // resolve just that one trigger, leaving the bolt itself unresolved.
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'vivi')!.counters!.plus1).toBe(1);
        expect(s.counters.health.player_2).toBe(19); // 1 from Vivi's spark (bolt still on stack)
        // A creature spell does NOT trigger it.
        const before = s.fields.battlefield.player_1!.find(c => c.id === 'vivi')!.counters!.plus1;
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'mystic' }).state;
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'vivi')!.counters!.plus1).toBe(before);
    });

    // ── Delighted Halfling (4th restricted pool: legendary-only, uncounterable) ─
    it('{T}: adds {C} (the unrestricted mode)', () => {
        let s = makeState({ battlefield: { player_1: [onField('halfling', 'delighted_halfling')], player_2: [] } });
        s = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'halfling', abilityKey: 'colorless' }).state;
        expect(s.counters.floating_mana.player_1).toBe('C');
        expect(s.counters.floating_mana_legendary.player_1).toBe('');
    });

    it('legendary-restricted mana pays a legendary spell and makes it uncounterable', () => {
        let s = makeState({ floating: { player_1: '', player_2: 'UU' },
            battlefield: { player_1: [onField('halfling', 'delighted_halfling')], player_2: [] },
            hand: { player_1: [mtgCard('tamiyo', 'tamiyo_inquisitive_student')],
                player_2: [mtgCard('cs', 'counterspell')] } });
        // Float one legendary-restricted U from the Halfling, then cast a legendary spell with it.
        s = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'halfling', abilityKey: 'legendary_u' }).state;
        expect(s.counters.floating_mana_legendary.player_1).toBe('U');
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'tamiyo' }).state;
        const onStack = s.fields.stack.find(c => c.id === 'tamiyo')!;
        expect(onStack.counters!.cantBeCountered).toBe(true);
        expect(s.counters.floating_mana_legendary.player_1).toBe(''); // legendary pool spent
        // Opponent cannot counter it (targetStackSpell rejects the uncounterable target).
        expect(act(s, 'CAST_SPELL', 'player_2', { cardId: 'cs', targets: ['tamiyo'] }).error).toBeTruthy();
    });

    // ── Candelabra of Tawnos (X-cost ability with an X-bound target count) ────
    const candState = (floating: string) => makeState({ floating: { player_1: floating, player_2: '' },
        battlefield: { player_1: [
            onField('cand', 'candelabra_of_tawnos'),
            onField('l1', 'forest', { tapped: true }),
            onField('l2', 'island', { tapped: true }),
            onField('l3', 'mountain', { tapped: true }),
        ], player_2: [] } });

    it('X is bound to available mana — X greater than payable is rejected', () => {
        const s = candState('CC'); // only 2 mana, but X=3 targets three lands
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'cand', abilityKey: 'untap', x: 3, targets: ['l1', 'l2', 'l3'] }).error)
            .toMatch(/not enough mana/i);
    });

    // ── Deathrite Shaman (targeted graveyard abilities; the first isn't a
    //    mana ability — it uses the stack and its mana is a resolution color) ──
    const drsState = (floating: string) => makeState({ floating: { player_1: floating, player_2: '' },
        battlefield: { player_1: [onField('drs', 'deathrite_shaman')], player_2: [] },
        graveyard: {
            player_1: [],
            player_2: [mtgCard('gyland', 'forest'), mtgCard('gybolt', 'lightning_bolt'), mtgCard('gycrea', 'elvish_mystic')],
        } });

    it('each ability only accepts a graveyard card of its own type', () => {
        const s = drsState('B');
        // attune wants a land, not the bolt.
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'drs', abilityKey: 'attune', targets: ['gybolt'] }).error)
            .toMatch(/not a land/i);
        // drain wants an instant/sorcery, not the land.
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'drs', abilityKey: 'drain', targets: ['gyland'] }).error)
            .toMatch(/not a.*instant or sorcery/i);
    });

    // BATCHED: two graveyard-targeting sources share the one widened target
    // universe (enumTargetUniverse now includes graveyard cards); each source's
    // guard still filters to its own legal targets.
    it('enumerates graveyard targets for both Deathrite Shaman and Agatha (one universe, two sources; guards still filter)', () => {
        const s = makeState({
            floating: { player_1: 'BG', player_2: '' }, // pays Deathrite's {B}/{G}; {T}-only abilities always offered
            battlefield: { player_1: [
                onField('drs', 'deathrite_shaman'),
                { ...mtgCard('cauld', 'agathas_soul_cauldron'), counters: { tapped: false } } as MtgCardInstance,
            ], player_2: [] },
            graveyard: { player_1: [], player_2: [mtgCard('gycrea', 'elvish_mystic'), mtgCard('gyland', 'forest')] },
        });
        const abil = availableActions(mtgDsl, s, 'player_1').filter(a => a.type === 'ACTIVATE_ABILITY');
        const aims = (src: string, key: string) => abil
            .filter(a => (a.payload as { sourceId?: string })?.sourceId === src && (a.payload as { abilityKey?: string })?.abilityKey === key)
            .map(a => ((a.payload as { targets: string[] }).targets)[0]);
        // Agatha's harvest exiles ANY graveyard card → both offered (and nothing else, e.g. no battlefield/player aims survive its guard).
        expect(aims('cauld', 'harvest').sort()).toEqual(['gycrea', 'gyland']);
        // Deathrite feast wants a creature card; attune wants a land — guards filter the shared universe.
        expect(aims('drs', 'feast')).toEqual(['gycrea']);
        expect(aims('drs', 'attune')).toEqual(['gyland']);
    });

    it('Thopter Foundry: the {W/B}{U} hybrid cost is payable off black mana', () => {
        const s = makeState({
            floating: { player_1: 'BU', player_2: '' }, // no white — the {W/B} pip must accept black
            hand: { player_1: [mtgCard('tf', 'thopter_foundry')], player_2: [] },
        });
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'tf' }).error).toBeUndefined();
    });

    // ── Urza, Lord High Artificer ────────────────────────────────────────────
    const urzaState = (extra: Partial<Parameters<typeof makeState>[0]> = {}) => makeState({
        floating: { player_1: '', player_2: '' },
        battlefield: { player_1: [onField('urza', 'urza_lord_high_artificer'), onField('rock', 'sol_ring')], player_2: [] },
        ...extra });

    it("the mana ability rejects a missing, non-artifact, or already-tapped choice", () => {
        const s = urzaState({ battlefield: { player_1: [
            onField('urza', 'urza_lord_high_artificer'), onField('rock', 'sol_ring'),
            onField('bear', 'elvish_mystic'), onField('tapped', 'sol_ring', { tapped: true }),
        ], player_2: [] } });
        expect(act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'urza', abilityKey: 'artifice' }).error).toMatch(/tapCost/i);
        expect(act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'urza', abilityKey: 'artifice', tapCost: 'bear' }).error).toMatch(/not an untapped artifact/i);
        expect(act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'urza', abilityKey: 'artifice', tapCost: 'tapped' }).error).toMatch(/already tapped/i);
    });

    it("the {5} ability shuffles, exiles the (post-shuffle) top card, and grants a free play this turn", () => {
        let s = urzaState({ floating: { player_1: 'CCCCC', player_2: '' },
            deck: { player_1: [mtgCard('d1', 'lightning_bolt'), mtgCard('d2', 'forest'), mtgCard('d3', 'counterspell')], player_2: [] } });
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'urza', abilityKey: 'gamble', targets: [] }).state;
        s = resolveStack(s);
        const exiled = s.fields.exile.player_1!;
        expect(exiled.length).toBe(1); // exactly one card exiled from the top
        expect(exiled[0]!.counters!.impulsePlayableBy).toBe('player_1');
        expect(exiled[0]!.counters!.impulseTurn).toBe(s.turnState.turnNumber);
        expect(exiled[0]!.counters!.grantedCastCost).toBe('0'); // "without paying its mana cost"
        expect(s.fields.deck.player_1!.length).toBe(2);
    });

    // ── Hogaak, Arisen Necropolis (convoke + delve + can't-spend-mana) ────────
    const fiveForests = (prefix: string) => Array.from({ length: 5 }, (_, i) => mtgCard(`${prefix}${i}`, 'forest'));
    const hogaakState = (extra: Partial<Parameters<typeof makeState>[0]> = {}) => makeState({
        floating: { player_1: '', player_2: '' },
        hand: { player_1: [mtgCard('hog', 'hogaak_arisen_necropolis')], player_2: [] },
        battlefield: { player_1: [onField('c1', 'grizzly_bears'), onField('c2', 'grizzly_bears')], player_2: [] },
        graveyard: { player_1: fiveForests('g'), player_2: [] },
        ...extra });

    it("casts for {0} mana via convoke (colored pips) + delve (generic); enters as an 8/8", () => {
        const s = hogaakState();
        const r = act(s, 'CAST_SPELL', 'player_1', { cardId: 'hog', payment: {
            convoke: [{ id: 'c1', pays: 'G' }, { id: 'c2', pays: 'G' }], // the two {B/G} pips
            exileFromGraveyard: ['g0', 'g1', 'g2', 'g3', 'g4'], // the 5 generic
        } });
        expect(r.error).toBeUndefined();
        const s2 = resolveStack(r.state);
        expect((s2.fields.battlefield.player_1 || []).some(c => c.entityId === 'hogaak_arisen_necropolis')).toBe(true);
        expect(s2.fields.battlefield.player_1!.find(c => c.id === 'c1')!.counters!.tapped).toBe(true);
        expect(s2.fields.battlefield.player_1!.find(c => c.id === 'c2')!.counters!.tapped).toBe(true);
        expect(s2.fields.graveyard.player_1!.length).toBe(0); // 5 delved
        expect(s2.counters.floating_mana.player_1).toBe(''); // no mana spent
    });

    it("a convoke creature can only pay a pip of its own color", () => {
        const s = hogaakState();
        // c1 is green; it cannot pay a {B} pip.
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'hog', payment: {
            convoke: [{ id: 'c1', pays: 'B' }, { id: 'c2', pays: 'G' }],
            exileFromGraveyard: ['g0', 'g1', 'g2', 'g3', 'g4'],
        } }).error).toMatch(/not B/i);
    });

    it("may be cast from the graveyard on its own convoke/delve fuel", () => {
        const s = hogaakState({
            hand: { player_1: [], player_2: [] },
            graveyard: { player_1: [mtgCard('hog', 'hogaak_arisen_necropolis'), ...fiveForests('g')], player_2: [] },
        });
        const r = act(s, 'CAST_SPELL', 'player_1', { cardId: 'hog', payment: {
            convoke: [{ id: 'c1', pays: 'G' }, { id: 'c2', pays: 'G' }],
            exileFromGraveyard: ['g0', 'g1', 'g2', 'g3', 'g4'],
        } });
        expect(r.error).toBeUndefined();
        const s2 = resolveStack(r.state);
        expect((s2.fields.battlefield.player_1 || []).some(c => c.entityId === 'hogaak_arisen_necropolis')).toBe(true);
    });
});
