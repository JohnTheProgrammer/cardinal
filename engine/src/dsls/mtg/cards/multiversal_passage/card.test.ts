// Per-card oracle test for Multiversal Passage. Oracle:
//   "As this land enters, choose a basic land type. Then you may pay 2 life. If
//    you don't, it enters tapped. This land is the chosen type."
// Modeled as a PERMANENT_ENTERED trigger that posts a paired {type,payLife}
// choice; resolveChoice stamps the chosen type and either pays 2 life or taps.
import { MState, mtgCard, makeState, act } from '../../tests/harness.js';

/** Play the passage from hand through the REAL entry path (so the printed
 *  `attune` trigger actually registers), then resolve that trigger off the
 *  stack (CR 603.3) so its `attune` choice posts. Bounded + error-checked. */
function playPassage(s: MState, cardId: string): MState {
    const r = act(s, 'PLAY_LAND', 'player_1', { cardId });
    if (r.error) throw new Error(r.error);
    s = r.state;
    for (let i = 0; i < 12 && s.fields.pending_choices.length === 0; i++) {
        const p = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!);
        if (p.error) throw new Error(p.error);
        s = p.state;
    }
    return s;
}

const passageOnBf = (s: MState, id: string) =>
    s.fields.battlefield.player_1!.find(c => c.id === id)!;

describe('Multiversal Passage — choose a type, pay 2 life or enter tapped', () => {
    it('pay-2-life arm: enters untapped as the chosen basic type, life drops by 2', () => {
        let s = makeState({ hand: { player_1: [mtgCard('mp', 'multiversal_passage')], player_2: [] } });
        s = playPassage(s, 'mp');
        const choice = s.fields.pending_choices[0]!;
        expect(choice.entityId).toBe('multiversal_passage_attune');
        const done = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { type: 'Island', payLife: true } });
        expect(done.error).toBeUndefined();
        s = done.state;
        const land = passageOnBf(s, 'mp');
        expect(land.counters?.chosenType).toBe('Island');
        expect(land.counters?.tapped).toBeFalsy();       // paid → untapped
        expect(s.counters.health.player_1).toBe(18);      // 20 − 2
    });

    it("don't-pay arm: enters tapped as the chosen type, life unchanged", () => {
        let s = makeState({ hand: { player_1: [mtgCard('mp', 'multiversal_passage')], player_2: [] } });
        s = playPassage(s, 'mp');
        const done = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { type: 'Mountain', payLife: false } });
        expect(done.error).toBeUndefined();
        s = done.state;
        const land = passageOnBf(s, 'mp');
        expect(land.counters?.chosenType).toBe('Mountain');
        expect(land.counters?.tapped).toBe(true);         // did not pay → tapped
        expect(s.counters.health.player_1).toBe(20);
    });

    it('rejects a non-basic type and a missing payLife flag', () => {
        let s = makeState({ hand: { player_1: [mtgCard('mp', 'multiversal_passage')], player_2: [] } });
        s = playPassage(s, 'mp');
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { type: 'Gate', payLife: false } }).error).toBeTruthy();
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { type: 'Island' } }).error).toBeTruthy();
    });

    it('totality at 1 life: cannot pay 2, but the decline arm keeps the choice satisfiable', () => {
        let s = makeState({
            health: { player_1: 1, player_2: 20 },
            hand: { player_1: [mtgCard('mp', 'multiversal_passage')], player_2: [] },
        });
        s = playPassage(s, 'mp');
        // Paying is illegal at 1 life…
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { type: 'Forest', payLife: true } }).error).toBeTruthy();
        // …but the don't-pay arm keeps the choice satisfiable (no deadlock) → enters tapped.
        const done = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { type: 'Forest', payLife: false } });
        expect(done.error).toBeUndefined();
        s = done.state;
        expect(passageOnBf(s, 'mp').counters?.tapped).toBe(true);
        expect(s.counters.health.player_1).toBe(1);
    });
});
