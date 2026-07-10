// Per-card oracle test for Urza's Bauble. Oracle:
//   {T}, Sacrifice this artifact: Look at a card at random in target player's
//   hand. You draw a card at the beginning of the next turn's upkeep.
// Its delayed-draw row reuses Mishra's Bauble's `delayed_draw` trigger (same
// sourceTemplateId), anchored to the CONTROLLER — so the class-(f) batched
// re-find is exercised here too.
import { MState, mtgCard, makeState, act, passUntil, drainStack, MtgCardInstance } from '../../tests/harness.js';

const toNextUpkeep = (s: MState): MState => drainStack(passUntil(s, 'upkeep', 'player_2'));
const bauble = (id: string) => ({ ...mtgCard(id, 'urzas_bauble'), counters: { tapped: false, summoningSickness: false, damage: 0 } }) as MtgCardInstance;
const lib = (n: number, entityId = 'island', prefix = 'd') => Array.from({ length: n }, (_, i) => mtgCard(`${prefix}${i}`, entityId));

function resolve(s: MState): MState {
    for (let i = 0; i < 20 && s.fields.stack.length > 0 && s.fields.pending_choices.length === 0; i++) {
        const r = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!);
        if (r.error) throw new Error(r.error);
        s = r.state;
    }
    return s;
}

describe("Urza's Bauble", () => {
    it('activate: taps+sacrifices to glimpse a random card in a hand, then draws at the next upkeep', () => {
        let s = makeState({
            battlefield: { player_1: [bauble('b1')], player_2: [] },
            hand: { player_1: [], player_2: [mtgCard('h1', 'mountain'), mtgCard('h2', 'lightning_bolt')] },
            deck: { player_1: lib(5), player_2: lib(5, 'mountain', 'q') },
        });
        const act1 = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'b1', abilityKey: 'glimpse', targets: ['player_2'] });
        expect(act1.error).toBeUndefined();
        s = resolve(act1.state);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'b1')).toBe(true);  // sacrificed
        expect(s.fields.hand.player_2).toHaveLength(2);                            // peek is non-destructive
        expect((s.effects ?? []).some(e => e.key === 'delayed_draw')).toBe(true);  // scheduled draw
        s = toNextUpkeep(s);
        expect(s.fields.hand.player_1!.length).toBe(1);                            // controller drew exactly one
        expect((s.effects ?? []).some(e => e.key === 'delayed_draw')).toBe(false); // one-shot row consumed
    });

    it('BATCHED: two Baubles sacrificed the same turn each schedule an independent draw (class (f), no collapse)', () => {
        let s = makeState({
            battlefield: { player_1: [bauble('b1'), bauble('b2')], player_2: [] },
            hand: { player_1: [], player_2: [mtgCard('h1', 'mountain')] },
            deck: { player_1: lib(6), player_2: lib(6, 'mountain', 'q') },
        });
        for (const id of ['b1', 'b2']) {
            const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: id, abilityKey: 'glimpse', targets: ['player_2'] });
            expect(r.error).toBeUndefined();
            s = resolve(r.state);
        }
        expect((s.effects ?? []).filter(e => e.key === 'delayed_draw')).toHaveLength(2); // two distinct rows
        const handBefore = s.fields.hand.player_1!.length;
        s = toNextUpkeep(s);
        expect(s.fields.hand.player_1!.length).toBe(handBefore + 2); // BOTH fire — index-consumed, not collapsed
        expect((s.effects ?? []).some(e => e.key === 'delayed_draw')).toBe(false);
    });

    it('requires exactly one target player', () => {
        const s = makeState({ battlefield: { player_1: [bauble('b1')], player_2: [] }, deck: { player_1: lib(3), player_2: lib(3, 'mountain', 'q') } });
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'b1', abilityKey: 'glimpse', targets: [] }).error).toBeTruthy();
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'b1', abilityKey: 'glimpse', targets: ['player_1', 'player_2'] }).error).toBeTruthy();
    });

    it('totality: glimpsing an EMPTY hand still schedules the draw and does not crash (no random pick)', () => {
        let s = makeState({
            battlefield: { player_1: [bauble('b1')], player_2: [] },
            hand: { player_1: [], player_2: [] }, // target has nothing to look at
            deck: { player_1: lib(3), player_2: lib(3, 'mountain', 'q') },
        });
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'b1', abilityKey: 'glimpse', targets: ['player_2'] });
        expect(r.error).toBeUndefined();
        s = resolve(r.state);
        expect((s.effects ?? []).some(e => e.key === 'delayed_draw')).toBe(true);
        s = toNextUpkeep(s);
        expect(s.fields.hand.player_1!.length).toBe(1); // controller's own draw still happens
    });

    it('can also target your own hand', () => {
        let s = makeState({
            battlefield: { player_1: [bauble('b1')], player_2: [] },
            hand: { player_1: [mtgCard('mine', 'island')], player_2: [] },
            deck: { player_1: lib(3), player_2: lib(3, 'mountain', 'q') },
        });
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'b1', abilityKey: 'glimpse', targets: ['player_1'] });
        expect(r.error).toBeUndefined();
        s = resolve(r.state);
        expect((s.effects ?? []).some(e => e.key === 'delayed_draw')).toBe(true);
        expect(s.fields.hand.player_1).toHaveLength(1); // still there — peeked, not moved
    });
});
