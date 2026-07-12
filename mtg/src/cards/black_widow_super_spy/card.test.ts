// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from '../../tests/harness.js';

// Black Widow, Super Spy — Menace. "Whenever Black Widow deals combat damage
// to a player, that player exiles cards from the top of their library until
// they exile a nonland card. You may put a +1/+1 counter on Black Widow. If
// you don't, you may cast the exiled nonland card until end of turn and mana
// of any type can be spent to cast it."
describe('Black Widow, Super Spy — infiltrate on combat damage', () => {
    const onField = (id: string, entityId: string, counters: Record<string, unknown> = { tapped: false, summoningSickness: false, damage: 0 }) =>
        ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;
    const trigRow = (iid: string, src: string) =>
        ({ instanceId: iid, sourceInstanceId: src, sourceTemplateId: 'black_widow_super_spy', key: 'infiltrate', kind: 'trigger', order: 0 });
    const toDamage = (s: MState, attackerIds: string[]): MState => {
        s = declareAttackers(s, 'player_1', attackerIds).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // → blockers
        s = declareBlockers(s, 'player_2', []).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // → damage
        return s;
    };
    const bw = (s: MState, id: string) => s.fields.battlefield.player_1!.find(c => c.id === id)!;

    it('exiles cards until a nonland; taking the +1/+1 counter leaves the nonland non-castable', () => {
        // Library: two lands then a nonland → all three exile, walk stops at nl.
        let s = makeState({
            phaseId: 'combat_attackers',
            deck: { player_1: [], player_2: [mtgCard('L1', 'island'), mtgCard('L2', 'mountain'), mtgCard('nl', 'lightning_bolt')] },
            battlefield: { player_1: [onField('spy', 'black_widow_super_spy')], player_2: [] },
        });
        s = { ...s, effects: [trigRow('inf', 'spy')] } as MState;
        s = toDamage(s, ['spy']);
        s = drainStack(s, (st, pc) => pc.entityId === 'black_widow_super_spy_spoils'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { counter: true } }).state : null);
        expect(bw(s, 'spy').counters!.plus1).toBe(1);
        const exiled = s.fields.exile.player_2!.map(c => c.id);
        expect(exiled).toEqual(['L1', 'L2', 'nl']);                 // exiled to the VICTIM's pile, until the nonland
        expect(s.fields.exile.player_2!.find(c => c.id === 'nl')!.counters?.impulsePlayableBy).toBeUndefined();
    });

    it('declining the counter impulses the nonland (any-type mana rider stamped)', () => {
        let s = makeState({
            phaseId: 'combat_attackers',
            deck: { player_1: [], player_2: [mtgCard('L1', 'island'), mtgCard('nl', 'lightning_bolt')] },
            battlefield: { player_1: [onField('spy', 'black_widow_super_spy')], player_2: [] },
        });
        s = { ...s, effects: [trigRow('inf', 'spy')] } as MState;
        s = toDamage(s, ['spy']);
        s = drainStack(s, (st, pc) => pc.entityId === 'black_widow_super_spy_spoils'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { counter: false } }).state : null);
        expect(bw(s, 'spy').counters!.plus1).toBeUndefined();      // no counter
        const nl = s.fields.exile.player_2!.find(c => c.id === 'nl')!;
        expect(nl.counters!.impulsePlayableBy).toBe('player_1');   // castable by BW's controller
        expect(nl.counters!.impulseTurn).toBe(s.turnState.turnNumber);
        expect(nl.counters!.castAnyColor).toBe(true);              // "mana of any type" rider
    });

    it('all-lands library: exiles the whole library, no nonland to cast — the counter is the only spoil', () => {
        // Totality: the walk never finds a nonland, so every card exiles and the
        // decline arm has nothing to impulse.
        let s = makeState({
            phaseId: 'combat_attackers',
            deck: { player_1: [], player_2: [mtgCard('L1', 'island'), mtgCard('L2', 'mountain')] },
            battlefield: { player_1: [onField('spy', 'black_widow_super_spy')], player_2: [] },
        });
        s = { ...s, effects: [trigRow('inf', 'spy')] } as MState;
        s = toDamage(s, ['spy']);
        // Decline the counter: with no nonland exiled, nothing becomes castable.
        s = drainStack(s, (st, pc) => pc.entityId === 'black_widow_super_spy_spoils'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { counter: false } }).state : null);
        expect(s.fields.exile.player_2!.map(c => c.id)).toEqual(['L1', 'L2']); // whole library exiled
        expect(s.fields.deck.player_2 ?? []).toHaveLength(0);
        expect(s.fields.exile.player_2!.some(c => c.counters?.impulsePlayableBy)).toBe(false); // nothing to cast
    });

    it('empty library: the trigger finds nothing to exile and poses no choice (totality)', () => {
        let s = makeState({
            phaseId: 'combat_attackers',
            deck: { player_1: [], player_2: [] }, // victim's library empty
            battlefield: { player_1: [onField('spy', 'black_widow_super_spy')], player_2: [] },
        });
        s = { ...s, effects: [trigRow('inf', 'spy')] } as MState;
        s = toDamage(s, ['spy']);
        s = drainStack(s);
        expect(s.fields.pending_choices).toHaveLength(0);  // no spoils choice on an empty library
        expect(bw(s, 'spy').counters!.plus1).toBeUndefined();
        expect(s.counters.health.player_2).toBe(18);       // combat damage still landed
    });

    it('BATCHED: one infiltrate firing exiles the whole run of cards as a single settle batch', () => {
        // Black Widow is a UNIQUE Legendary, so two copies can never share a
        // combat-damage batch (the legend rule forbids the board). The batch
        // that DOES arise is the walk itself: the handle emits many moveEntity
        // siblings in ONE settle (three lands then a nonland) — they must all
        // land without colliding, and the one nonland dug to is the last exiled.
        let s = makeState({
            phaseId: 'combat_attackers',
            deck: { player_1: [], player_2: [
                mtgCard('L1', 'island'), mtgCard('L2', 'mountain'), mtgCard('L3', 'forest'),
                mtgCard('nl', 'lightning_bolt'), mtgCard('L4', 'plains'),
            ] },
            battlefield: { player_1: [onField('spy', 'black_widow_super_spy')], player_2: [] },
        });
        s = { ...s, effects: [trigRow('inf', 'spy')] } as MState;
        s = toDamage(s, ['spy']);
        s = drainStack(s, (st, pc) => pc.entityId === 'black_widow_super_spy_spoils'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { counter: false } }).state : null);
        // Exiled the run up to and including the first nonland — as one batch,
        // preserving order, leaving the card beyond it in the library.
        expect(s.fields.exile.player_2!.map(c => c.id)).toEqual(['L1', 'L2', 'L3', 'nl']);
        expect(s.fields.deck.player_2!.map(c => c.id)).toEqual(['L4']); // the card past the nonland stays
        // Declined the counter → the nonland (only) is castable.
        expect(s.fields.exile.player_2!.find(c => c.id === 'nl')!.counters!.impulsePlayableBy).toBe('player_1');
        expect(s.fields.exile.player_2!.filter(c => c.counters?.impulsePlayableBy)).toHaveLength(1);
    });
});
