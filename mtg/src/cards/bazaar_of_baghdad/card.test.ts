// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from '../../tests/harness.js';

// Bazaar of Baghdad — "{T}: Draw two cards, then discard three cards."
// The land's whole identity is card DISADVANTAGE: it nets -1 card every use
// (draw 2, discard 3). The ability resolves off the stack, THEN posts the
// discard choice (an authored id-array enumerator, so the seat has offers).
describe('Bazaar of Baghdad — {T}: draw two, discard three', () => {
    const land = (id: string, entityId: string) => ({ ...mtgCard(id, entityId), counters: { tapped: false } });

    it('draws two then discards three — a net loss of one card', () => {
        let s = makeState({
            hand: { player_1: [mtgCard('h1', 'shock'), mtgCard('h2', 'shock')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'mountain'), mtgCard('d3', 'forest')], player_2: [] },
            battlefield: { player_1: [land('bz', 'bazaar_of_baghdad')], player_2: [] },
        });
        const act1 = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'bz', abilityKey: 'bazaar' });
        expect(act1.error).toBeUndefined();
        s = act1.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // ability resolves → draw 2 + post discard
        expect(s.fields.hand.player_1!).toHaveLength(4);   // 2 held + 2 drawn
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'bz')!.counters!.tapped).toBe(true); // {T} paid
        expect(s.fields.pending_choices[0]!.entityId).toBe('bazaar_of_baghdad_discard');

        const toDiscard = s.fields.hand.player_1!.slice(0, 3).map(c => c.id);
        const res = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { discard: toDiscard } });
        expect(res.error).toBeUndefined();
        s = res.state;
        expect(s.fields.hand.player_1!).toHaveLength(1);   // 4 − 3 = net −1 from the two started with
        expect(s.fields.graveyard.player_1!.map(c => c.id).sort()).toEqual([...toDiscard].sort());
    });

    it('discarding too few / a non-hand card is rejected; exactly three distinct is required', () => {
        let s = makeState({
            hand: { player_1: [mtgCard('h1', 'shock'), mtgCard('h2', 'shock')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'mountain'), mtgCard('d3', 'forest')], player_2: [] },
            battlefield: { player_1: [land('bz', 'bazaar_of_baghdad')], player_2: [] },
        });
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'bz', abilityKey: 'bazaar' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        const hand = s.fields.hand.player_1!.map(c => c.id);
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { discard: hand.slice(0, 2) } }).error)
            .toMatch(/3 distinct/i);                                    // two is not three
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { discard: [hand[0]!, hand[0]!, hand[1]!] } }).error)
            .toMatch(/3 distinct/i);                                    // duplicates rejected
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { discard: [hand[0]!, hand[1]!, 'ghost'] } }).error)
            .toMatch(/3 distinct/i);                                    // 'ghost' not in hand
    });

    it('totality: with fewer than three cards after the draw, discard down to the whole hand', () => {
        // Empty hand + a 2-card library: draw 2 → hand of 2, so need = min(3, 2) = 2.
        let s = makeState({
            hand: { player_1: [], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'mountain')], player_2: [] },
            battlefield: { player_1: [land('bz', 'bazaar_of_baghdad')], player_2: [] },
        });
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'bz', abilityKey: 'bazaar' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.hand.player_1!).toHaveLength(2);
        const pc = s.fields.pending_choices[0]!;
        // Authored enumerator offers the C(2,2) = single legal answer.
        const offers = (mtgDsl.cards!['bazaar_of_baghdad'] as any).choices.discard
            .enumerateAnswers(s, pc, 'player_1') as { discard: string[] }[];
        expect(offers).toHaveLength(1);
        expect(offers[0]!.discard).toHaveLength(2);
        const res = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: offers[0]! });
        expect(res.error).toBeUndefined();
        s = res.state;
        expect(s.fields.hand.player_1 ?? []).toHaveLength(0); // discarded the whole hand
        expect(s.fields.graveyard.player_1!).toHaveLength(2);
    });

    it('BATCHED: two Bazaars activated together each post their own distinct discard choice', () => {
        // Two Bazaars on the stack: each resolution posts a separately-keyed
        // discard choice (choiceTemplateId disambiguated by the source id), so
        // the two churns never collide.
        let s = makeState({
            hand: { player_1: [mtgCard('h1', 'shock')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'mountain'), mtgCard('d3', 'forest'), mtgCard('d4', 'plains')], player_2: [] },
            battlefield: { player_1: [land('bz1', 'bazaar_of_baghdad'), land('bz2', 'bazaar_of_baghdad')], player_2: [] },
        });
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'bz1', abilityKey: 'bazaar' }).state;
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'bz2', abilityKey: 'bazaar' }).state;
        expect(s.fields.stack).toHaveLength(2);

        // Resolve + answer each discard choice as it posts (bounded loop).
        for (let i = 0; i < 12 && (s.fields.stack.length > 0 || s.fields.pending_choices.length > 0); i++) {
            const pc = s.fields.pending_choices[0];
            if (pc && pc.entityId === 'bazaar_of_baghdad_discard') {
                const need = Math.min(3, s.fields.hand.player_1!.length);
                const discard = s.fields.hand.player_1!.slice(0, need).map(c => c.id);
                const res = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { discard } });
                expect(res.error).toBeUndefined();
                s = res.state; continue;
            }
            if (s.fields.stack.length > 0) { s = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!).state; continue; }
            break;
        }
        expect(s.fields.stack).toHaveLength(0);
        // Started 1 in hand; two Bazaars each drew 2 (=5) and discarded 3+3=6 total,
        // but the second churn is capped by hand size — net: hand ends small, GY grows.
        expect(s.fields.battlefield.player_1!.filter(c => c.counters!.tapped)).toHaveLength(2); // both tapped
        expect(s.fields.graveyard.player_1!.length).toBeGreaterThanOrEqual(4);
    });
});
