// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from '../../tests/harness.js';

describe('Tamiyo, Collector of Tales', () => {
    // Tamiyo's static is a source-anchored no_forced_discard_sac replacement row
    // registered on ENTRY — direct battlefield placement in makeState does NOT
    // register it, so the static tests add the row by hand (the ability tests
    // cast her, exercising the real entry path).
    type Eff = NonNullable<MState['effects']>[number];
    const tamiyoRow = (src: string): Eff => ({
        instanceId: `no_forced_discard_sac_${src}`,
        sourceInstanceId: src,
        sourceTemplateId: 'tamiyo_collector_of_tales',
        kind: 'replacement',
        key: 'no_forced_discard_sac',
        order: 0,
    });
    const tamiyoPerm = (id: string) =>
        ({ ...mtgCard(id, 'tamiyo_collector_of_tales'), counters: { loyalty: 5 } }) as MtgCardInstance;
    const withRow = (s: MState, ...rows: Eff[]): MState =>
        ({ ...s, effects: [...(s.effects ?? []), ...rows] });
    const resolveTop = (s: MState, first: string, second: string): MState => {
        s = act(s, 'EXCHANGE_PRIORITY', first).state;
        s = act(s, 'EXCHANGE_PRIORITY', second).state;
        return s;
    };

    it('BATCHED: an opponent Hymn to Tourach forcing two discards on the protected player is fully prevented', () => {
        let s = withRow(makeState({
            activePlayerId: 'player_2', priority: 'player_2',
            floating: { player_1: '', player_2: 'BB' },
            hand: {
                player_1: [mtgCard('h1', 'shock'), mtgCard('h2', 'island'), mtgCard('h3', 'mountain')],
                player_2: [mtgCard('hymn', 'hymn_to_tourach')],
            },
            battlefield: { player_1: [tamiyoPerm('tam')], player_2: [] },
        }), tamiyoRow('tam'));

        s = act(s, 'CAST_SPELL', 'player_2', { cardId: 'hymn', targets: ['player_1'] }).state;
        s = resolveTop(s, 'player_2', 'player_1'); // Hymn resolves → two random discards, both replaced

        // The batch of two forced discards is entirely prevented.
        expect(s.fields.hand.player_1!.map(c => c.id).sort()).toEqual(['h1', 'h2', 'h3']);
        expect(s.fields.graveyard.player_1 ?? []).toHaveLength(0);
    });

    it("does NOT block the protected player's OWN discard (Faithless Looting loots normally)", () => {
        let s = withRow(makeState({
            floating: { player_1: 'R', player_2: '' },
            hand: { player_1: [mtgCard('fl', 'faithless_looting')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'mountain'), mtgCard('d3', 'shock')], player_2: [] },
            battlefield: { player_1: [tamiyoPerm('tam')], player_2: [] },
        }), tamiyoRow('tam'));

        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'fl' }).state;
        s = resolveTop(s, 'player_1', 'player_2'); // draws two, posts the toss choice
        const toss = s.fields.pending_choices[0]!;
        expect(toss.entityId).toBe('faithless_looting_toss');
        const hand = s.fields.hand.player_1!.map(c => c.id);
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { discard: hand.slice(0, 2) } }).state;

        // The self-discard (causer === discarder) is NOT prevented.
        expect(s.fields.graveyard.player_1!.map(c => c.id)).toEqual(expect.arrayContaining(hand.slice(0, 2)));
    });

    it("prevents an opponent's edict on the protected player, but the SAME edict still hits an unprotected opponent", () => {
        // Protected: Sheoldred's Edict posts NO sacrifice choice; the creature lives.
        let prot = withRow(makeState({
            activePlayerId: 'player_2', priority: 'player_2',
            floating: { player_1: '', player_2: 'BB' },
            hand: { player_1: [], player_2: [mtgCard('edict', 'sheoldreds_edict')] },
            battlefield: { player_1: [tamiyoPerm('tam'), readyCreature('sailor', 'spectral_sailor')], player_2: [] },
        }), tamiyoRow('tam'));
        prot = act(prot, 'CAST_SPELL', 'player_2', { cardId: 'edict', targets: [], options: ['nontoken'] }).state;
        prot = resolveTop(prot, 'player_2', 'player_1');
        expect(prot.fields.pending_choices).toHaveLength(0); // no unanswerable/forced pick
        expect(prot.fields.battlefield.player_1!.map(c => c.id)).toContain('sailor'); // nothing sacrificed

        // Unprotected (no row): behaviour-preserving — the edict posts the pick
        // and the creature is sacrificed.
        let open = makeState({
            activePlayerId: 'player_2', priority: 'player_2',
            floating: { player_1: '', player_2: 'BB' },
            hand: { player_1: [], player_2: [mtgCard('edict', 'sheoldreds_edict')] },
            battlefield: { player_1: [readyCreature('sailor', 'spectral_sailor')], player_2: [] },
        });
        open = act(open, 'CAST_SPELL', 'player_2', { cardId: 'edict', targets: [], options: ['nontoken'] }).state;
        open = resolveTop(open, 'player_2', 'player_1');
        const pick = open.fields.pending_choices[0]!;
        expect(pick.counters!.chooser).toBe('player_1');
        open = act(open, 'SUBMIT_CHOICE', 'player_1', { answer: { sacrifice: 'sailor' } }).state;
        expect(open.fields.graveyard.player_1!.map(c => c.id)).toContain('sailor');
    });

    it("does NOT block the protected player's OWN sacrifice cost (Zuran Orb)", () => {
        let s = withRow(makeState({
            health: { player_1: 18, player_2: 20 },
            battlefield: { player_1: [tamiyoPerm('tam'),
                ({ ...mtgCard('orb', 'zuran_orb'), counters: {} }) as MtgCardInstance,
                ({ ...mtgCard('sw', 'swamp'), counters: {} }) as MtgCardInstance], player_2: [] },
        }), tamiyoRow('tam'));
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'orb', abilityKey: 'gain', payment: { sacrifice: ['sw'] } }).state;
        // Own-cost sacrifice is on a different path (payment.sacrifice) and is
        // never gated by canForceSacrifice: the land is gone at activation.
        expect(s.fields.graveyard.player_1!.map(c => c.id)).toEqual(['sw']);
    });

    it('+1: names a nonland card, digs the top four, matches to hand and the rest to the graveyard (invalid name rejected)', () => {
        let s = makeState({
            floating: { player_1: 'GGUU', player_2: '' },
            hand: { player_1: [mtgCard('tam', 'tamiyo_collector_of_tales')], player_2: [] },
            deck: { player_1: [mtgCard('s1', 'shock'), mtgCard('s2', 'shock'), mtgCard('l1', 'island'), mtgCard('l2', 'mountain'), mtgCard('extra', 'shock')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'tam' }).state;
        s = resolveTop(s, 'player_1', 'player_2'); // Tamiyo enters (loyalty 5)
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'tam')!.counters!.loyalty).toBe(5);

        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'tam', abilityKey: 'collect' }).state;
        s = resolveTop(s, 'player_1', 'player_2'); // +1 resolves → posts name_a_card
        const name = s.fields.pending_choices[0]!;
        expect(name.entityId).toBe('tamiyo_collector_of_tales_name_a_card');

        // A land name (or a nonexistent one) is rejected by the validator.
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { name: 'Island' } }).error).toMatch(/nonland card/i);
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { name: 'No Such Card ZZZ' } }).error).toMatch(/nonland card/i);

        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { name: 'Shock' } }).state;
        // Top four were [s1 Shock, s2 Shock, l1 Island, l2 Mountain]: the two
        // Shocks to hand, the two lands to the graveyard; 'extra' stays on top.
        expect(s.fields.hand.player_1!.map(c => c.id).sort()).toEqual(['s1', 's2']);
        expect(s.fields.graveyard.player_1!.map(c => c.id).sort()).toEqual(['l1', 'l2']);
        expect(s.fields.deck.player_1!.map(c => c.id)).toEqual(['extra']);
    });

    it('−3: returns a chosen card from your graveyard to hand; a foreign graveyard target is illegal', () => {
        let s = makeState({
            floating: { player_1: 'GGUU', player_2: '' },
            hand: { player_1: [mtgCard('tam', 'tamiyo_collector_of_tales')], player_2: [] },
            graveyard: { player_1: [mtgCard('g1', 'shock')], player_2: [mtgCard('foreign', 'shock')] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'tam' }).state;
        s = resolveTop(s, 'player_1', 'player_2');

        // A card in the OPPONENT's graveyard is not a legal target.
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'tam', abilityKey: 'regrow', targets: ['foreign'] }).error)
            .toMatch(/your own graveyard/i);

        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'tam', abilityKey: 'regrow', targets: ['g1'] }).state;
        s = resolveTop(s, 'player_1', 'player_2'); // −3 resolves
        expect(s.fields.hand.player_1!.map(c => c.id)).toContain('g1');
        expect(s.fields.graveyard.player_1 ?? []).toHaveLength(0);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'tam')!.counters!.loyalty).toBe(2); // 5 − 3
    });
});
