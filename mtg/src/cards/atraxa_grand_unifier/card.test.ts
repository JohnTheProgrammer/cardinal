// Per-card oracle test, co-located with the card def.
// Oracle: "Flying, vigilance, deathtouch, lifelink. When Atraxa enters, reveal
// the top ten cards of your library. For each card type, you may put a card of
// that type from among the revealed cards into your hand. Put the rest on the
// bottom of your library in a random order."
import { MState, mtgCard, makeState, readyCreature, newGame, act, passUntil, ensureDeclareChoice, declareAttackers, declareBlockers, handIds, drainStack, hasKeywordTest, createGameState, settleState, dispatch, findEntity, playerView, playerDelta, availableActions, GameState, GameAction, addCosts, reduceGeneric, castingCost, mtgCrownStealRow, payMana, calculatePower, calculateToughness, effectsOn, currentTypes, currentSubtypes, isCreatureNow, hasKeyword, targetingRestrictionError, instanceColors, instanceName, MtgCounters, MtgFields, MtgCardDef, MtgEntityDef, MtgCardInstance, mtgDsl, greedyMtgBot } from '../../tests/harness.js';

/** Cast Atraxa (paying {3}{G}{W}{U}{B} from float) and resolve to the gather choice. */
const castAtraxa = (deck: MtgCardInstance[]): MState => {
    let s = makeState({
        floating: { player_1: 'GWUBCCC', player_2: '' },
        hand: { player_1: [mtgCard('atx', 'atraxa_grand_unifier')], player_2: [] },
        deck: { player_1: deck, player_2: [] },
    });
    s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'atx' }).state;
    s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
    s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves → ETB unify trigger on the stack
    return drainStack(s);                               // unify resolves → reveal + gather choice pending
};

const tenCards = () => [
    mtgCard('cr', 'elvish_mystic'), mtgCard('ld', 'island'), mtgCard('in', 'shock'), mtgCard('ar', 'sol_ring'),
    ...['f1', 'f2', 'f3', 'f4', 'f5', 'f6'].map(x => mtgCard(x, 'island')),
];

describe('Atraxa, Grand Unifier', () => {
    it('has flying, vigilance, deathtouch, and lifelink', () => {
        const s = makeState({ battlefield: { player_1: [readyCreature('atx', 'atraxa_grand_unifier')], player_2: [] } });
        const atx = s.fields.battlefield.player_1![0]!;
        expect(hasKeyword(s, atx, 'flying')).toBe(true);
        expect(hasKeyword(s, atx, 'vigilance')).toBe(true);
        expect(hasKeyword(s, atx, 'deathtouch')).toBe(true);
        expect(hasKeyword(s, atx, 'lifelink')).toBe(true);
    });

    it('ETB: takes one card per chosen card type to hand; the rest go to the bottom (BATCHED multi-card resolution)', () => {
        // Four picks (creature/land/instant/artifact) are moved to hand and the
        // other six bottomed in ONE gather resolution. A pre-existing hand card
        // must survive untouched — proving the batch of moves doesn't clobber.
        let s = castAtraxa(tenCards());
        // seed an unrelated card already in hand
        s = { ...s, fields: { ...s.fields, hand: { ...s.fields.hand, player_1: [mtgCard('keep', 'forest')] } } } as MState;
        expect(s.fields.pending_choices[0]!.entityId).toBe('atraxa_grand_unifier_gather');
        const res = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { picks: { creature: 'cr', land: 'ld', instant: 'in', artifact: 'ar' } } });
        expect(res.error).toBeUndefined();
        s = res.state;
        expect(handIds(s, 'player_1').sort()).toEqual(['ar', 'cr', 'in', 'keep', 'ld']); // four taken + the pre-existing card
        expect(s.fields.deck.player_1!.map(c => c.id).sort()).toEqual(['f1', 'f2', 'f3', 'f4', 'f5', 'f6']); // rest bottomed
    });

    it('decline arm: taking nothing bottoms all revealed cards, hand unchanged', () => {
        let s = castAtraxa(tenCards());
        const before = handIds(s, 'player_1').length; // atraxa left hand on cast → 0
        const res = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: {} }); // picks omitted → take nothing
        expect(res.error).toBeUndefined();
        s = res.state;
        expect(handIds(s, 'player_1')).toHaveLength(before); // nothing taken
        expect(s.fields.deck.player_1!).toHaveLength(10);    // all ten still in library
    });

    it('rejects an ineligible pick: a card not of the assigned type, or the same card taken twice', () => {
        const s = castAtraxa(tenCards());
        // 'ld' is a land, not a creature.
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { picks: { creature: 'ld' } } }).error).toBeTruthy();
        // sol_ring ('ar') is both artifact-only; assigning it to two types = taking one card twice.
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { picks: { artifact: 'ar', creature: 'ar' } } }).error).toMatch(/only once|not a creature/i);
    });

    it('empty-universe (totality): entering with an empty library posts no choice and does not crash', () => {
        let s = makeState({
            floating: { player_1: 'GWUBCCC', player_2: '' },
            hand: { player_1: [mtgCard('atx', 'atraxa_grand_unifier')], player_2: [] },
            deck: { player_1: [], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'atx' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        const res = act(s, 'EXCHANGE_PRIORITY', 'player_2');
        expect(res.error).toBeUndefined();
        s = drainStack(res.state);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'atx')).toBe(true); // Atraxa resolved onto the board
        expect(s.fields.pending_choices).toHaveLength(0);                            // no unsatisfiable gather choice
        expect(handIds(s, 'player_1')).toHaveLength(0);
    });

    it('fewer than ten cards in library: reveals and works over what is there', () => {
        // Only three cards — n = 3; take the creature, bottom the other two.
        let s = castAtraxa([mtgCard('cr', 'elvish_mystic'), mtgCard('a', 'island'), mtgCard('b', 'island')]);
        expect(s.fields.pending_choices[0]!.entityId).toBe('atraxa_grand_unifier_gather');
        const res = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { picks: { creature: 'cr' } } });
        expect(res.error).toBeUndefined();
        s = res.state;
        expect(handIds(s, 'player_1')).toEqual(['cr']);
        expect(s.fields.deck.player_1!.map(c => c.id).sort()).toEqual(['a', 'b']);
    });
});
