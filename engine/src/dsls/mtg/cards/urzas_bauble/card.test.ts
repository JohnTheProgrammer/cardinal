// Per-card oracle test for Urza's Bauble. Oracle:
//   {T}, Sacrifice this artifact: Look at a card at random in target player's
//   hand. You draw a card at the beginning of the next turn's upkeep.
// Batch 7 G: this card shipped with an INVISIBLE look (reveal+conceal in one
// batch — no client moment), a delayed-draw row borrowing mishras_bauble's
// template id (the stack trigger wore the wrong card's face), and a player-id
// sourceInstanceId breaking presentation. The look now holds open behind an
// acknowledge choice (reveal with the post, conceal in the continuation — the
// Opt reference), and the row carries THIS card's template.
import { MState, mtgCard, makeState, act, passUntil, drainStack, MtgCardInstance } from '../../tests/harness.js';

const toNextUpkeep = (s: MState): MState => drainStack(passUntil(s, 'upkeep', 'player_2'));
const bauble = (id: string, tpl = 'urzas_bauble') => ({ ...mtgCard(id, tpl), counters: { tapped: false, summoningSickness: false, damage: 0 } }) as MtgCardInstance;
const lib = (n: number, entityId = 'island', prefix = 'd') => Array.from({ length: n }, (_, i) => mtgCard(`${prefix}${i}`, entityId));

/** Resolve the stack, then acknowledge the peek choice when one posts —
 *  asserting the decision-information contract on the way through: the choice
 *  NAMES the peeked card, the reveal is HELD OPEN for the peeker while the
 *  choice pends, and the acknowledgement CONCEALS it again. */
function resolve(s: MState): MState {
    for (let i = 0; i < 20 && s.fields.stack.length > 0 && s.fields.pending_choices.length === 0; i++) {
        const r = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!);
        if (r.error) throw new Error(r.error);
        s = r.state;
    }
    const look = s.fields.pending_choices.find(c => c.entityId === 'urzas_bauble_peek');
    if (look) {
        const cardId = look.counters?.cardId as string | undefined;
        expect(typeof cardId).toBe('string'); // params NAME the peeked card
        expect((s.reveals ?? []).some(rv => rv.entityId === cardId)).toBe(true); // look held open
        const r = act(s, 'SUBMIT_CHOICE', look.counters!.chooser as string, { choiceId: look.id, answer: { done: true } });
        if (r.error) throw new Error(r.error);
        s = r.state;
        expect((s.reveals ?? []).some(rv => rv.entityId === cardId)).toBe(false); // concealed after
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
        // The delayed-draw row carries THIS card's template (batch 7 G — it
        // used to borrow mishras_bauble's, so the trigger wore the wrong face).
        const row = (s.effects ?? []).find(e => e.key === 'delayed_draw');
        expect(row?.sourceTemplateId).toBe('urzas_bauble');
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

    it("CROSS-TEMPLATE: an Urza's and a Mishra's row the same turn each draw independently", () => {
        let s = makeState({
            battlefield: { player_1: [bauble('u1'), bauble('m1', 'mishras_bauble')], player_2: [] },
            hand: { player_1: [], player_2: [mtgCard('h1', 'mountain')] },
            deck: { player_1: lib(6), player_2: lib(4, 'mountain', 'q') },
        });
        const r1 = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'u1', abilityKey: 'glimpse', targets: ['player_2'] });
        expect(r1.error).toBeUndefined();
        s = resolve(r1.state);
        const r2 = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'm1', abilityKey: 'peek', targets: ['player_2'] });
        expect(r2.error).toBeUndefined();
        s = r2.state;
        for (let i = 0; i < 20 && s.fields.stack.length > 0 && s.fields.pending_choices.length === 0; i++) {
            const r = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!);
            if (r.error) throw new Error(r.error);
            s = r.state;
        }
        const mLook = s.fields.pending_choices.find(c => c.entityId === 'mishras_bauble_look');
        expect(mLook).toBeDefined();
        const ack = act(s, 'SUBMIT_CHOICE', mLook!.counters!.chooser as string, { choiceId: mLook!.id, answer: { done: true } });
        expect(ack.error).toBeUndefined();
        s = ack.state;
        // One row per template — each handler consumes ONLY its own rows even
        // though both anchor on the same controller (the per-template filter).
        const rows = (s.effects ?? []).filter(e => e.key === 'delayed_draw');
        expect(rows.map(e => e.sourceTemplateId).sort()).toEqual(['mishras_bauble', 'urzas_bauble']);
        const handBefore = s.fields.hand.player_1!.length;
        s = toNextUpkeep(s);
        expect(s.fields.hand.player_1!.length).toBe(handBefore + 2); // both fired
        expect((s.effects ?? []).some(e => e.key === 'delayed_draw')).toBe(false);
    });

    it('requires exactly one target player', () => {
        const s = makeState({ battlefield: { player_1: [bauble('b1')], player_2: [] }, deck: { player_1: lib(3), player_2: lib(3, 'mountain', 'q') } });
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'b1', abilityKey: 'glimpse', targets: [] }).error).toBeTruthy();
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'b1', abilityKey: 'glimpse', targets: ['player_1', 'player_2'] }).error).toBeTruthy();
    });

    it('totality: glimpsing an EMPTY hand posts NO peek choice, still schedules the draw', () => {
        let s = makeState({
            battlefield: { player_1: [bauble('b1')], player_2: [] },
            hand: { player_1: [], player_2: [] }, // target has nothing to look at
            deck: { player_1: lib(3), player_2: lib(3, 'mountain', 'q') },
        });
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'b1', abilityKey: 'glimpse', targets: ['player_2'] });
        expect(r.error).toBeUndefined();
        s = resolve(r.state);
        expect(s.fields.pending_choices.find(c => c.entityId === 'urzas_bauble_peek')).toBeUndefined();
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
