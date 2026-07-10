// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from './harness.js';

describe('Cube Wave 1 — the cost pipeline', () => {
    const artifact = (id: string, entityId: string, counters: Record<string, unknown> = {}) =>
        ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;

    it('a pitch cost cannot be paid with the spell itself, or with an off-color card', () => {
        const s = makeState({
            activePlayerId: 'player_2', phaseId: 'main1', priority: 'player_1',
            hand: { player_1: [mtgCard('fow', 'force_of_will'), mtgCard('shock2', 'shock')], player_2: [] },
            stack: [{ ...mtgCard('bolt_s', 'shock'), counters: { controller: 'player_2', targets: 'player_1' } } as MtgCardInstance],
        });
        expect(act(s, 'CAST_SPELL', 'player_1', {
            cardId: 'fow', targets: ['bolt_s'], method: 'pitch', payment: { exileFromHand: ['fow'] },
        }).error).toContain('cannot pay its own pitch cost');
        expect(act(s, 'CAST_SPELL', 'player_1', {
            cardId: 'fow', targets: ['bolt_s'], method: 'pitch', payment: { exileFromHand: ['shock2'] },
        }).error).toContain('is not U');
    });

    it("Force of Negation: pitch is opponent-turn only, and its counter EXILES the spell", () => {
        // On p1's own turn the pitch method is unavailable…
        let own = makeState({
            hand: { player_1: [mtgCard('fon', 'force_of_negation'), mtgCard('opt1', 'opt')], player_2: [] },
            stack: [{ ...mtgCard('sleight_s', 'sleight_of_hand'), counters: { controller: 'player_2' } } as MtgCardInstance],
        });
        expect(act(own, 'CAST_SPELL', 'player_1', {
            cardId: 'fon', targets: ['sleight_s'], method: 'pitch', payment: { exileFromHand: ['opt1'] },
        }).error).toMatch(/opponent's turn/);

        // …on p2's turn it works, and the countered spell is EXILED.
        let s = makeState({
            activePlayerId: 'player_2', phaseId: 'main1', priority: 'player_1',
            hand: { player_1: [mtgCard('fon', 'force_of_negation'), mtgCard('opt1', 'opt')], player_2: [] },
            stack: [{ ...mtgCard('sleight_s', 'sleight_of_hand'), counters: { controller: 'player_2' } } as MtgCardInstance],
        });
        s = act(s, 'CAST_SPELL', 'player_1', {
            cardId: 'fon', targets: ['sleight_s'], method: 'pitch', payment: { exileFromHand: ['opt1'] },
        }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // FoN resolves
        expect(s.fields.exile.player_2!.map(c => c.id)).toContain('sleight_s'); // exiled, not buried
        expect((s.fields.graveyard.player_2 ?? []).map(c => c.id)).not.toContain('sleight_s');
    });

    it('Gush: returning two Islands is the whole cost — both in hand, two cards drawn', () => {
        let s = makeState({
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island')], player_2: [] },
            hand: { player_1: [mtgCard('gush', 'gush')], player_2: [] },
            battlefield: { player_1: [artifact('i1', 'island', { tapped: true }), artifact('i2', 'island', {})], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'gush', method: 'pitch', payment: { returnToHand: ['i1', 'i2'] } }).state;
        expect((s.fields.battlefield.player_1 ?? [])).toHaveLength(0); // both returned (tapped one too)
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.hand.player_1!.map(c => c.id).sort()).toEqual(['d1', 'd2', 'i1', 'i2']);
    });

    it('Snuff Out: the life method needs a Swamp, the target must be nonblack, and 3 life cannot pay 4', () => {
        const noSwamp = makeState({
            hand: { player_1: [mtgCard('snuff', 'snuff_out')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('sailor', 'spectral_sailor')] },
        });
        expect(act(noSwamp, 'CAST_SPELL', 'player_1', { cardId: 'snuff', targets: ['sailor'], method: 'free' }).error)
            .toMatch(/requires controlling a Swamp/);

        let s = makeState({
            hand: { player_1: [mtgCard('snuff', 'snuff_out')], player_2: [] },
            battlefield: { player_1: [artifact('sw', 'swamp', {})], player_2: [readyCreature('sailor', 'spectral_sailor')] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'snuff', targets: ['sailor'], method: 'free' }).state;
        expect(s.counters.health.player_1).toBe(16);
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.graveyard.player_2!.map(c => c.id)).toContain('sailor');

        const lowLife = makeState({
            health: { player_1: 3, player_2: 20 },
            hand: { player_1: [mtgCard('snuff', 'snuff_out')], player_2: [] },
            battlefield: { player_1: [artifact('sw', 'swamp', {})], player_2: [readyCreature('sailor', 'spectral_sailor')] },
        });
        expect(act(lowLife, 'CAST_SPELL', 'player_1', { cardId: 'snuff', targets: ['sailor'], method: 'free' }).error)
            .toMatch(/Cannot pay 4 life/);
    });

    it('phyrexian pips: Dismember for {1} + 4 life shrinks a creature to death', () => {
        let s = makeState({
            floating: { player_1: 'C', player_2: '' },
            hand: { player_1: [mtgCard('dis', 'dismember')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('djinn', 'tempest_djinn')] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'dis', targets: ['djinn'], payment: { phyrexianLife: 2 } }).state;
        expect(s.counters.health.player_1).toBe(16); // 2 pips × 2 life
        expect(s.counters.floating_mana.player_1).toBe(''); // the {1} paid from pool
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        // Tempest Djinn is 0/4 base +1/+0 per own Island — -5/-5 is lethal (SBA).
        expect(s.fields.graveyard.player_2!.map(c => c.id)).toContain('djinn');
    });

    it('Black Lotus sacrifices for three of one color; the plan never auto-taps it', () => {
        // Auto-payment must NOT plan the Lotus: Tempest Djinn costs {U}{U}{U}…
        const s0 = makeState({
            hand: { player_1: [mtgCard('djinn', 'tempest_djinn')], player_2: [] },
            battlefield: { player_1: [artifact('lotus', 'black_lotus', {})], player_2: [] },
        });
        expect(act(s0, 'CAST_SPELL', 'player_1', { cardId: 'djinn' }).error).toContain('not enough mana');
        // …but activating it explicitly floats UUU, and then the cast works.
        let s = act(s0, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'lotus', abilityKey: 'u' }).state;
        expect(s.counters.floating_mana.player_1).toBe('UUU');
        expect(s.fields.graveyard.player_1!.map(c => c.id)).toEqual(['lotus']); // sacrificed
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'djinn' }).state;
        expect(s.counters.floating_mana.player_1).toBe('');
    });

    it('Zuran Orb gains life through the gate — Screaming Nemesis turns it off', () => {
        let s = makeState({
            health: { player_1: 18, player_2: 20 },
            battlefield: { player_1: [artifact('orb', 'zuran_orb', {}), artifact('sw', 'swamp', {})], player_2: [] },
        });
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'orb', abilityKey: 'gain', payment: { sacrifice: ['sw'] } }).state;
        expect(s.fields.graveyard.player_1!.map(c => c.id)).toEqual(['sw']); // cost paid at activation
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.counters.health.player_1).toBe(20);

        // cant_gain_life latched (Screaming Nemesis hit the player): no gain.
        let blocked = makeState({
            health: { player_1: 18, player_2: 20 },
            battlefield: { player_1: [artifact('orb', 'zuran_orb', {}), artifact('sw', 'swamp', {})], player_2: [] },
        });
        blocked.counters.cant_gain_life.player_1 = true;
        blocked = act(blocked, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'orb', abilityKey: 'gain', payment: { sacrifice: ['sw'] } }).state;
        blocked = act(blocked, 'EXCHANGE_PRIORITY', 'player_1').state;
        blocked = act(blocked, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(blocked.counters.health.player_1).toBe(18); // sacrifice happened, gain did not
    });

    it('cycling: Miscalculation cycles for {2} through the stack and draws', () => {
        let s = makeState({
            floating: { player_1: 'CC', player_2: '' },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
            hand: { player_1: [mtgCard('misc', 'miscalculation')], player_2: [] },
        });
        s = act(s, 'CYCLE_CARD', 'player_1', { cardId: 'misc' }).state;
        expect(s.fields.graveyard.player_1!.map(c => c.id)).toEqual(['misc']); // discard is the cost
        expect(s.fields.stack).toHaveLength(1);                                // draw ability is respondable
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.hand.player_1!.map(c => c.id)).toEqual(['d1']);
    });

    it('enumeration offers a pitch-method shape when mana cannot pay', () => {
        const s = makeState({
            activePlayerId: 'player_2', phaseId: 'main1', priority: 'player_1',
            hand: { player_1: [mtgCard('fow', 'force_of_will'), mtgCard('opt1', 'opt')], player_2: [] },
            stack: [{ ...mtgCard('shock_s', 'shock'), counters: { controller: 'player_2' } } as MtgCardInstance],
        });
        const offers = mtgDsl.gameActions!.CAST_SPELL!.enumerate!(s, 'player_1')
            .filter(a => mtgDsl.gameActions!.CAST_SPELL!.guard!(s, a, { origin: 'external' }) === true);
        expect(offers.some(a => (a.payload as { method?: string }).method === 'pitch'
            && ((a.payload as { targets?: string[] }).targets ?? [])[0] === 'shock_s')).toBe(true);
    });
});
