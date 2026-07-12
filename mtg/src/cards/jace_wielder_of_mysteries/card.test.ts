// Per-card oracle test for Jace, Wielder of Mysteries (a planeswalker). Oracle:
//   Static: "If you would draw a card while your library has no cards in it, you
//            win the game instead."
//   +1: "Target player mills two cards. Draw a card."
//   −8: "Draw seven cards. Then if your library has no cards in it, you win the game."
// The static is an engine replacement in DRAW_CARD (onEmpty) that flips the
// normal deck-out LOSS into a win while Jace is on the battlefield; the loyalty
// abilities are the mill/draw and the deck-yourself finisher.
import { MState, mtgCard, makeState, act, drainStack, MtgCardInstance } from '../../tests/harness.js';

const walker = (id: string, entityId: string, loyalty: number) =>
    ({ ...mtgCard(id, entityId), counters: { loyalty, activations_loyalty: 0 } }) as MtgCardInstance;
const jaceOf = (s: MState) => s.fields.battlefield.player_1!.find(c => c.id === 'jace');

// Resolve a loyalty ability that's just been activated (both pass, drain stack).
function resolveAbility(s: MState): MState {
    s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
    s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
    return drainStack(s);
}

describe('Jace, Wielder of Mysteries', () => {
    it('static: the empty-library draw becomes a WIN, not the deck-out loss', () => {
        // p1 is the active player with an EMPTY library; the natural draw step
        // would normally deck them out (CR 704.5c) — Jace flips it to a win.
        let s = makeState({
            activePlayerId: 'player_1', phaseId: 'upkeep',
            deck: { player_1: [], player_2: [mtgCard('q1', 'island')] },
            battlefield: { player_1: [walker('jace', 'jace_wielder_of_mysteries', 4)], player_2: [] },
        });
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        const res = act(s, 'EXCHANGE_PRIORITY', 'player_2'); // → draw step → p1 draws from empty
        expect(res.error).toBeUndefined();
        s = res.state;
        expect(s.counters.decked.player_1).toBe(false); // NOT decked
        expect(s.counters.winner).toBe('player_1');
        expect(s.counters.game_over).toBe(true);
    });

    it('+1: target player mills two, then you draw a card (loyalty 4 → 5)', () => {
        let s = makeState({
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island')],
                    player_2: [mtgCard('q1', 'mountain'), mtgCard('q2', 'mountain'), mtgCard('q3', 'mountain')] },
            battlefield: { player_1: [walker('jace', 'jace_wielder_of_mysteries', 4)], player_2: [] },
        });
        const a = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'jace', abilityKey: 'erode_mind', targets: ['player_2'] });
        expect(a.error).toBeUndefined();
        s = a.state;
        expect(jaceOf(s)!.counters!.loyalty).toBe(5); // paid up front
        s = resolveAbility(s);
        expect(s.fields.graveyard.player_2!.map(c => c.id)).toEqual(['q1', 'q2']); // milled two
        expect(s.fields.deck.player_2!.map(c => c.id)).toEqual(['q3']);
        expect(s.fields.hand.player_1!.map(c => c.id)).toEqual(['d1']); // Jace's controller drew
    });

    it("−8: 'draw seven' from a short library empties it and wins the game", () => {
        let s = makeState({
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island'), mtgCard('d3', 'island')], player_2: [mtgCard('q1', 'island')] },
            battlefield: { player_1: [walker('jace', 'jace_wielder_of_mysteries', 8)], player_2: [] },
        });
        const a = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'jace', abilityKey: 'mind_flood' });
        expect(a.error).toBeUndefined();
        s = resolveAbility(a.state);
        expect(s.counters.winner).toBe('player_1'); // drew the last card, library empty → win
        expect(s.counters.game_over).toBe(true);
    });

    it('−8: with a library deeper than seven, you draw seven and do NOT win', () => {
        let s = makeState({
            deck: { player_1: Array.from({ length: 9 }, (_, i) => mtgCard(`d${i}`, 'island')), player_2: [mtgCard('q1', 'island')] },
            battlefield: { player_1: [walker('jace', 'jace_wielder_of_mysteries', 8)], player_2: [] },
        });
        const a = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'jace', abilityKey: 'mind_flood' });
        expect(a.error).toBeUndefined();
        s = resolveAbility(a.state);
        expect(s.counters.game_over).toBe(false);
        expect(s.fields.deck.player_1!).toHaveLength(2); // 9 − 7 = 2 left
        expect(s.fields.hand.player_1!).toHaveLength(7);
    });

    it('−8 is unaffordable at low loyalty (needs eight to pay)', () => {
        const s = makeState({
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
            battlefield: { player_1: [walker('jace', 'jace_wielder_of_mysteries', 4)], player_2: [] },
        });
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'jace', abilityKey: 'mind_flood' }).error)
            .toMatch(/insufficient loyalty/i);
    });
});
