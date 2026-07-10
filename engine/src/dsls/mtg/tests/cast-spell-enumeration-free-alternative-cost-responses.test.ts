// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { makeState, mtgCard, availableActions, mtgDsl, MtgCardDef, MtgCardInstance, GameAction } from './harness.js';

// ISSUE 1 — free/alternative-cost responses MUST be offered at the seat
// boundary. Dogfooding surfaced a fear that a pitch/free/evoke cast is never
// offered when the NORMAL mana cost is unpayable, on the opponent's turn, in
// response to a spell on the stack — so the client's smart-pass could never
// stop to let the human pitch a Force of Negation / evoke a Subtlety. The
// enumerator must offer every PAYABLE method, not just the mana-payable ones.
//
// This locks the whole instant-speed free-response class at the exact bug
// scenario: activePlayerId = the OPPONENT, we hold priority responding, ZERO
// mana available, the alternate cost IS payable, and a legal target exists.
// (The evoke-with-mana test is the sibling that covers your-own-turn casts.)
describe('CAST_SPELL enumeration — free/alternative-cost responses on the opponent turn (zero mana)', () => {
    // A richly provisioned responder board so every kind of pitch fodder + alt
    // target exists at once: fodder of all five colours in hand, two Islands +
    // two Mountains + a Swamp + a creature on our side, an artifact + a creature
    // on theirs, and BOTH a creature spell and a noncreature spell on the stack.
    const build = (templateId: string, opts: { activePlayerId?: string } = {}): ReturnType<typeof makeState> => makeState({
        activePlayerId: opts.activePlayerId ?? 'player_2', // the OPPONENT's turn
        priority: 'player_1',                              // we respond
        floating: { player_1: '', player_2: '' },          // ZERO mana available
        hand: {
            player_1: [
                mtgCard('pitch', templateId),
                mtgCard('f_w', 'solitude'),        // white fodder
                mtgCard('f_u', 'spectral_sailor'), // blue fodder
                mtgCard('f_r', 'fury'),            // red fodder
                mtgCard('f_g', 'endurance'),       // green fodder
                mtgCard('f_b', 'grief'),           // black fodder
            ],
            player_2: [],
        },
        battlefield: {
            player_1: [mtgCard('isl1', 'island'), mtgCard('isl2', 'island'),
                       mtgCard('mtn1', 'mountain'), mtgCard('mtn2', 'mountain'),
                       mtgCard('swamp1', 'swamp'), mtgCard('mycreat', 'grizzly_bears')],
            player_2: [mtgCard('artenemy', 'sol_ring'), mtgCard('enemycreat', 'grizzly_bears')],
        },
        stack: [mtgCard('creatspell', 'superior_spider_man'), mtgCard('noncreatspell', 'shock')],
    });

    const methodOffers = (s: ReturnType<typeof makeState>): GameAction[] =>
        availableActions(mtgDsl, s, 'player_1').filter(a =>
            a.type === 'CAST_SPELL'
            && a.payload?.cardId === 'pitch'
            && (a.payload as Record<string, unknown>).method !== undefined);

    // The instant-speed / Flash free-response cards whose alternate cost the
    // universal board above can pay, and which have a legal target here.
    const freeResponders = [
        'daze', 'force_of_negation', 'force_of_will', 'force_of_vigor', 'gush',
        'fireblast', 'snuff_out', 'pyrokinesis', 'once_upon_a_time',
        'solitude', 'subtlety', 'endurance',
    ];

    it('the pool still contains every free-response card this test locks', () => {
        for (const id of freeResponders) expect(mtgDsl.cards![id]).toBeDefined();
    });

    it.each(freeResponders)('%s offers its free/alternative-cost cast responding on the opponent turn with zero mana', (templateId) => {
        const offers = methodOffers(build(templateId));
        expect(offers.length).toBeGreaterThan(0);
        // Every offered method shape must carry a concrete, guard-satisfying
        // alternate-cost payment (an id-cost names its cards; a pure-life cost
        // like Snuff Out / Once Upon a Time carries an empty payment object).
        const cost = Object.values((mtgDsl.cards![templateId] as MtgCardDef).alternateCosts!)[0]!.cost as Record<string, unknown> | undefined;
        if (cost && (cost.exileFromHand || cost.returnToHand || cost.sacrifice)) {
            expect(offers.every(o => {
                const pay = (o.payload as Record<string, unknown>).payment as Record<string, unknown> | undefined;
                return pay !== undefined && Object.values(pay).some(v => Array.isArray(v) && v.length > 0);
            })).toBe(true);
        }
    });

    it('Subtlety (Flash evoke) IS offered as a free response while a creature spell is on the stack — the exact dogfooding scenario', () => {
        // Force of Negation could NOT counter Superior Spider-Man (a creature
        // spell; FoN is noncreature-only) — that offer's absence is correct.
        // Subtlety is the real free answer and MUST surface: it's a Flash
        // creature you evoke for free; its ETB (not the cast) then bounces the
        // creature spell, so the CAST itself is untargeted. What matters is that
        // the free evoke response is offered at all while the spell sits on the
        // stack — that is what lets the client's smart-pass stop for the human.
        const offers = methodOffers(build('subtlety'));
        expect(offers.length).toBeGreaterThan(0);
        expect(offers.every(o => o.payload!.method === 'evoke')).toBe(true);
        // and the pitch names the exiled blue card, so the offer is not a dead end.
        expect(offers.every(o => {
            const ex = ((o.payload as Record<string, unknown>).payment as { exileFromHand?: unknown })?.exileFromHand;
            return Array.isArray(ex) && ex.length === 1;
        })).toBe(true);
    });

    it('Pyrokinesis (divided damage) offers its free pitch cast WITH a valid division payload', () => {
        // The enumerator must stamp the guard-required payload.division onto a
        // divided-damage spell, or both its normal AND its pitch cast are
        // silently unofferable (the class bug this issue fixed).
        const offers = methodOffers(build('pyrokinesis'));
        expect(offers.length).toBeGreaterThan(0);
        for (const o of offers) {
            const p = o.payload as Record<string, unknown>;
            const division = p.division as Record<string, number> | undefined;
            const targets = p.targets as string[];
            expect(division).toBeDefined();
            expect(Object.keys(division!)).toEqual(targets);
            expect(Object.values(division!).reduce((a, b) => a + b, 0)).toBe(4);
        }
    });

    it('an availability-gated pitch respects its window at the seat boundary (Force of Negation vs Mine Collapse)', () => {
        // Force of Negation: pitch is available only on an OPPONENT's turn.
        const fonOpp = methodOffers(build('force_of_negation', { activePlayerId: 'player_2' }));
        const fonOwn = methodOffers(build('force_of_negation', { activePlayerId: 'player_1' }));
        expect(fonOpp.length).toBeGreaterThan(0);
        expect(fonOwn.length).toBe(0); // not our opponent's turn ⇒ no free pitch
        // Mine Collapse: its sacrifice-a-Mountain alt is available only on YOUR
        // turn — the mirror gate. Offered on our turn, withheld on the opponent's.
        const mineOpp = methodOffers(build('mine_collapse', { activePlayerId: 'player_2' }));
        const mineOwn = methodOffers(build('mine_collapse', { activePlayerId: 'player_1' }));
        expect(mineOpp.length).toBe(0);
        expect(mineOwn.length).toBeGreaterThan(0);
    });
});
