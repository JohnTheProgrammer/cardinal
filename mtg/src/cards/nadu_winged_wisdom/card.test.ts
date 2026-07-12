// Per-card oracle test for Nadu, Winged Wisdom. Oracle:
//   "Flying
//    Creatures you control have 'Whenever this creature becomes the target of a
//    spell or ability, reveal the top card of your library. If it's a land card,
//    put it onto the battlefield. Otherwise, put it into your hand. This ability
//    triggers only twice each turn.'"
// Modeled as a global trigger on Nadu over the Leovold event set; the twice-per-
// turn cap rides an `activations_nadu` counter. Each reveal defers to the
// trigger's RESOLUTION (deck read at resolve time), so back-to-back reveals
// consume SEQUENTIAL library tops — never a stale fire-time snapshot.
import { MState, mtgCard, makeState, readyCreature, act, MtgCardInstance } from '../../tests/harness.js';

/** Nadu + a second creature on p1's board, wisdom trigger registered; `topIds`
 *  seed p1's library (ids starting 'land' become forests, else shocks) and
 *  `bolts` bolts sit in p1's hand. Mirrors wave-10m's naduBoard. */
function naduBoard(topIds: string[], bolts: number): MState {
    const s = makeState({
        floating: { player_1: 'R'.repeat(bolts), player_2: '' },
        battlefield: {
            player_1: [readyCreature('nadu', 'nadu_winged_wisdom'), readyCreature('targ', 'hired_claw')],
            player_2: [readyCreature('foe', 'hired_claw')],
        },
        hand: { player_1: Array.from({ length: bolts }, (_, i) => mtgCard(`bolt${i}`, 'lightning_bolt')), player_2: [] },
        deck: { player_1: topIds.map(id => mtgCard(id, id.startsWith('land') ? 'forest' : 'shock')), player_2: [] },
    });
    s.effects = [{ instanceId: 'nadu_w', sourceInstanceId: 'nadu', sourceTemplateId: 'nadu_winged_wisdom', kind: 'trigger', key: 'wisdom', order: 0 }];
    return s;
}

/** Resolve just the wisdom trigger sitting above the bolt (one priority round). */
const resolveWisdom = (s: MState): MState => {
    s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
    return act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
};
const bf = (s: MState) => s.fields.battlefield.player_1!;
const activations = (s: MState, id: string) => bf(s).find(c => c.id === id)!.counters?.activations_nadu;

describe('Nadu, Winged Wisdom — targeted-reveal engine', () => {
    it('a land reveal enters the battlefield; a nonland reveal goes to hand', () => {
        let s = naduBoard(['land0'], 1);
        s = resolveWisdom(act(s, 'CAST_SPELL', 'player_1', { cardId: 'bolt0', targets: ['targ'] }).state);
        expect(bf(s).some(c => c.id === 'land0')).toBe(true);   // land → battlefield
        expect(s.fields.deck.player_1!.some(c => c.id === 'land0')).toBe(false);
        expect(activations(s, 'targ')).toBe(1);
    });

    it('SEQUENTIAL reveals: two targetings of one creature consume the top TWO cards in order (no stale snapshot)', () => {
        // Library top is a nonland then a land. If the handle cached the deck at
        // fire time, the second reveal would re-grab the first card; instead each
        // resolves against the live library, so 'a0' → hand and 'land1' → play.
        let s = naduBoard(['a0', 'land1'], 2);
        s = resolveWisdom(act(s, 'CAST_SPELL', 'player_1', { cardId: 'bolt0', targets: ['targ'] }).state);
        s = resolveWisdom(act(s, 'CAST_SPELL', 'player_1', { cardId: 'bolt1', targets: ['targ'] }).state);
        expect(s.fields.hand.player_1!.some(c => c.id === 'a0')).toBe(true);   // first reveal → hand
        expect(bf(s).some(c => c.id === 'land1')).toBe(true);                  // second reveal → battlefield
        expect(s.fields.deck.player_1!.length).toBe(0);                        // both consumed, none duplicated
        expect(activations(s, 'targ')).toBe(2);
    });

    it('twice-per-turn cap: a third targeting of the same creature reveals nothing', () => {
        let s = naduBoard(['a0', 'a1', 'a2'], 3);
        s = resolveWisdom(act(s, 'CAST_SPELL', 'player_1', { cardId: 'bolt0', targets: ['targ'] }).state);
        s = resolveWisdom(act(s, 'CAST_SPELL', 'player_1', { cardId: 'bolt1', targets: ['targ'] }).state);
        // Third cast is over the cap → no wisdom trigger, so no extra reveal.
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'bolt2', targets: ['targ'] }).state;
        expect(activations(s, 'targ')).toBe(2);
        expect(s.fields.deck.player_1!.some(c => c.id === 'a2')).toBe(true); // third card untouched
    });

    it('each creature has its OWN cap: targeting two different creatures reveals the top two', () => {
        let s = naduBoard(['a0', 'a1'], 2);
        s = resolveWisdom(act(s, 'CAST_SPELL', 'player_1', { cardId: 'bolt0', targets: ['targ'] }).state);
        s = resolveWisdom(act(s, 'CAST_SPELL', 'player_1', { cardId: 'bolt1', targets: ['nadu'] }).state);
        expect(s.fields.hand.player_1!.map(c => c.id).sort()).toEqual(['a0', 'a1']);
        expect(activations(s, 'targ')).toBe(1);
        expect(activations(s, 'nadu')).toBe(1);
    });

    it("does not fire when a spell targets a creature you don't control", () => {
        let s = naduBoard(['a0'], 1);
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'bolt0', targets: ['foe'] }).state; // opponent's creature
        expect(s.fields.deck.player_1!.some(c => c.id === 'a0')).toBe(true); // nothing revealed
        expect(s.fields.hand.player_1!.some(c => c.id === 'a0')).toBe(false);
    });

    it('totality: an empty library reveals nothing and does not crash', () => {
        let s = naduBoard([], 1);
        const r = act(s, 'CAST_SPELL', 'player_1', { cardId: 'bolt0', targets: ['targ'] });
        expect(r.error).toBeUndefined();
        s = resolveWisdom(r.state);
        expect(activations(s, 'targ')).toBe(1); // cap consumed even with nothing to reveal
        expect(s.fields.hand.player_1!.length).toBe(0);
    });
});
