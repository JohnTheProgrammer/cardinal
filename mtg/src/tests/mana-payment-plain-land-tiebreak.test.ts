// MTG tests migrated from the mtg.test.ts monolith. Shared driver + toolkit
// come from the harness barrel; see src/dsls/mtg/tests/harness.ts.
import { mtgCard, makeState, mtgDsl } from './harness.js';
import { planManaPayment } from '../utils.js';

// ISSUE 2 — when a cost is payable multiple ways, the planner prefers tapping a
// plain land over a creature-land / mana-dork (spends no attacker or blocker)
// and over a utility land with a non-mana activated ability (keeps that option
// live). This is ONLY a tiebreak among equally-good producers: the
// most-constrained-per-pip ordering stays primary.
describe('planManaPayment — plain-land tiebreak among equal producers', () => {
    const tappedIds = (plan: ReturnType<typeof planManaPayment>) => plan!.taps.map(t => t.permanentId);

    it('taps a basic over a creature mana source for a generic pip ({1})', () => {
        const s = makeState({
            battlefield: { player_1: [mtgCard('birds', 'birds_of_paradise'), mtgCard('forest', 'forest')], player_2: [] },
        });
        const plan = planManaPayment(s, 'player_1', '1');
        expect(plan).not.toBeNull();
        expect(tappedIds(plan)).toEqual(['forest']); // NOT the Bird
    });

    it('taps a basic over a utility (man-)land for a generic pip ({1})', () => {
        // Celestial Colonnade carries a non-mana activated ability (animate) —
        // worth keeping untapped. It's untapped here (makeState default).
        const s = makeState({
            battlefield: { player_1: [mtgCard('colonnade', 'celestial_colonnade'), mtgCard('island', 'island')], player_2: [] },
        });
        const plan = planManaPayment(s, 'player_1', '1');
        expect(plan).not.toBeNull();
        expect(tappedIds(plan)).toEqual(['island']); // NOT the Colonnade
    });

    it('still spends a creature-land when it is the ONLY way to pay the generic', () => {
        const s = makeState({
            battlefield: { player_1: [mtgCard('birds', 'birds_of_paradise')], player_2: [] },
        });
        expect(tappedIds(planManaPayment(s, 'player_1', '1'))).toEqual(['birds']);
    });

    it('the tiebreak does NOT override most-constrained-per-pip ordering', () => {
        // Colonnade produces W or U (2 options); Island produces only U (1). A
        // {U} pip must still take the most-constrained Island even though the
        // penalty would otherwise be indifferent — colour flexibility is primary.
        const s = makeState({
            battlefield: { player_1: [mtgCard('colonnade', 'celestial_colonnade'), mtgCard('island', 'island')], player_2: [] },
        });
        expect(tappedIds(planManaPayment(s, 'player_1', 'U'))).toEqual(['island']);
    });

    it('the mana pool is still spent before any land is tapped', () => {
        const s = makeState({
            floating: { player_1: 'C', player_2: '' },
            battlefield: { player_1: [mtgCard('forest', 'forest')], player_2: [] },
        });
        // {1} paid entirely from the floating colorless — no taps at all.
        expect(planManaPayment(s, 'player_1', '1')!.taps).toEqual([]);
    });
});
