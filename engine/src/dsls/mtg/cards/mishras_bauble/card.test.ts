// Per-card oracle test, co-located with the card def. Oracle:
//   {T}, Sacrifice this artifact: Look at the top card of target player's
//   library. Draw a card at the beginning of the next turn's upkeep.
import { MState, mtgCard, makeState, act, passUntil, drainStack, MtgCardInstance } from '../../tests/harness.js';

// Cross into player_2's upkeep, then resolve the delayed-draw trigger that
// UPKEEP_BEGAN puts on the stack.
const toNextUpkeep = (s: MState): MState => drainStack(passUntil(s, 'upkeep', 'player_2'));

const bauble = (id: string) => ({ ...mtgCard(id, 'mishras_bauble'), counters: { tapped: false, summoningSickness: false, damage: 0 } }) as MtgCardInstance;
const lib = (n: number, entityId = 'island', prefix = 'd') =>
    Array.from({ length: n }, (_, i) => mtgCard(`${prefix}${i}`, entityId));

// Resolve the stack (the peek ability), bounded + error-checked, stopping at any pending choice.
function resolve(s: MState): MState {
    for (let i = 0; i < 20 && s.fields.stack.length > 0 && s.fields.pending_choices.length === 0; i++) {
        const r = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!);
        if (r.error) throw new Error(r.error);
        s = r.state;
    }
    return s;
}

describe("Mishra's Bauble", () => {
    it('activate: taps+sacrifices to peek, then draws at the next turn\'s upkeep', () => {
        let s = makeState({
            battlefield: { player_1: [bauble('b1')], player_2: [] },
            deck: { player_1: lib(5), player_2: lib(5, 'mountain', 'q') },
        });
        const act1 = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'b1', abilityKey: 'peek', targets: ['player_2'] });
        expect(act1.error).toBeUndefined();
        s = resolve(act1.state);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'b1')).toBe(true); // sacrificed
        expect((s.effects ?? []).some(e => e.key === 'delayed_draw')).toBe(true); // scheduled draw row
        const handBefore = s.fields.hand.player_1!.length;
        // Cross into player_2's upkeep — the delayed draw fires there.
        s = toNextUpkeep(s);
        expect(s.fields.hand.player_1!.length).toBe(handBefore + 1); // controller drew exactly one
        expect((s.effects ?? []).some(e => e.key === 'delayed_draw')).toBe(false); // one-shot row consumed
    });

    it('BATCHED: two Baubles sacrificed the same turn each schedule an independent draw (no collapse)', () => {
        let s = makeState({
            battlefield: { player_1: [bauble('b1'), bauble('b2')], player_2: [] },
            deck: { player_1: lib(6), player_2: lib(6, 'mountain', 'q') },
        });
        for (const id of ['b1', 'b2']) {
            const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: id, abilityKey: 'peek', targets: ['player_1'] });
            expect(r.error).toBeUndefined();
            s = resolve(r.state);
        }
        expect((s.effects ?? []).filter(e => e.key === 'delayed_draw')).toHaveLength(2); // two distinct rows
        const handBefore = s.fields.hand.player_1!.length;
        s = toNextUpkeep(s);
        // Both delayed draws must fire — the rows are seq-uniquified, not collapsed.
        expect(s.fields.hand.player_1!.length).toBe(handBefore + 2);
        expect((s.effects ?? []).some(e => e.key === 'delayed_draw')).toBe(false);
    });

    it('requires exactly one target player', () => {
        const s = makeState({ battlefield: { player_1: [bauble('b1')], player_2: [] }, deck: { player_1: lib(3), player_2: lib(3, 'mountain', 'q') } });
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'b1', abilityKey: 'peek', targets: [] }).error).toBeTruthy();
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'b1', abilityKey: 'peek', targets: ['player_1', 'player_2'] }).error).toBeTruthy();
    });

    it('totality: peeking a player with an empty library still schedules the draw and does not crash', () => {
        let s = makeState({
            battlefield: { player_1: [bauble('b1')], player_2: [] },
            deck: { player_1: lib(3), player_2: [] }, // target has nothing to peek
        });
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'b1', abilityKey: 'peek', targets: ['player_2'] });
        expect(r.error).toBeUndefined();
        s = resolve(r.state);
        expect((s.effects ?? []).some(e => e.key === 'delayed_draw')).toBe(true);
        s = toNextUpkeep(s);
        expect(s.fields.hand.player_1!.length).toBe(1); // controller's own draw still happens
    });
});
