// Per-card oracle test for Traumatic Critique. Shared driver + toolkit come
// from the MTG test harness barrel (src/dsls/mtg/tests/harness.ts).
//   {X}{U}{R} Instant — "deals X damage to any target. Draw two cards, then
//   discard a card."
import { MState, mtgCard, makeState, readyCreature, act, drainStack, MtgCardInstance } from '../../tests/harness.js';

const bear = (id: string) => readyCreature(id, 'grizzly_bears') as MtgCardInstance;

// drainStack rider: answer the "discard a card" toss by tossing the first hand
// card (or the empty selection when the hand is empty).
const answerToss = (s: MState, pc: MtgCardInstance): MState | null => {
    if (!pc.entityId!.includes('toss')) return null;
    const chooser = pc.counters!.chooser as string;
    const hand = (s.fields.hand[chooser] || []).map(c => c.id);
    const discard = hand.slice(0, Math.min(1, hand.length));
    const res = act(s, 'SUBMIT_CHOICE', chooser, { answer: { discard } });
    if (res.error) throw new Error(res.error);
    return res.state;
};

describe('Traumatic Critique — X damage to any target, then draw two discard one', () => {
    it('X=3 kills a creature, draws two, then discards one', () => {
        let s = makeState({
            floating: { player_1: '1UR' }, // {X=3}{U}{R} needs XUR = 3 generic + U + R? -> pay 3+U+R
            hand: { player_1: [mtgCard('tc', 'traumatic_critique')] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island'), mtgCard('d3', 'island')] },
            battlefield: { player_2: [bear('victim')], player_1: [] },
        });
        // {X}{U}{R} with X=3 → need CCCUR floating.
        s = { ...s, counters: { ...s.counters, floating_mana: { player_1: 'CCCUR', player_2: '' } } } as MState;
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'tc', x: 3, targets: ['victim'] });
        expect(cast.error).toBeUndefined();
        s = drainStack(cast.state, answerToss);
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'victim')).toBe(false); // 2/2 took 3 → dead
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'victim')).toBe(true);
        expect(s.fields.hand.player_1!.length).toBe(1); // drew 2 (d1,d2) then discarded 1
    });

    it('can point its damage at a player face (any target)', () => {
        let s = makeState({
            hand: { player_1: [mtgCard('tc', 'traumatic_critique')] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island')] },
        });
        s = { ...s, counters: { ...s.counters, floating_mana: { player_1: 'CCUR', player_2: '' } } } as MState; // X=2
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'tc', x: 2, targets: ['player_2'] });
        expect(cast.error).toBeUndefined();
        s = drainStack(cast.state, answerToss);
        expect(s.counters.health.player_2).toBe(18); // 2 damage to face
        expect(s.fields.hand.player_1!.length).toBe(1); // drew 2, discarded 1
    });

    it('X=0 deals no damage but still draws two and discards one', () => {
        let s = makeState({
            hand: { player_1: [mtgCard('tc', 'traumatic_critique')] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island')] },
            battlefield: { player_2: [bear('victim')], player_1: [] },
        });
        s = { ...s, counters: { ...s.counters, floating_mana: { player_1: 'UR', player_2: '' } } } as MState; // X=0
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'tc', x: 0, targets: ['victim'] });
        expect(cast.error).toBeUndefined();
        s = drainStack(cast.state, answerToss);
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'victim')).toBe(true); // 0 damage → survives
        expect(s.fields.hand.player_1!.length).toBe(1); // drew 2, discarded 1
    });

    it('the toss demands exactly one discard when the hand is non-empty (rejects an empty/oversized answer)', () => {
        let s = makeState({
            hand: { player_1: [mtgCard('tc', 'traumatic_critique')] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island')] },
            battlefield: { player_2: [bear('victim')], player_1: [] },
        });
        s = { ...s, counters: { ...s.counters, floating_mana: { player_1: 'CUR', player_2: '' } } } as MState; // X=1
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'tc', x: 1, targets: ['victim'] });
        expect(cast.error).toBeUndefined();
        // Resolve up to the toss without answering (bounded pass-through).
        let t = cast.state;
        for (let i = 0; i < 20 && !t.fields.pending_choices.some(c => c.entityId!.includes('toss')); i++) {
            const r = act(t, 'EXCHANGE_PRIORITY', t.counters.priority!);
            expect(r.error).toBeUndefined();
            t = r.state;
        }
        const toss = t.fields.pending_choices.find(c => c.entityId!.includes('toss'))!;
        expect(toss).toBeDefined();
        const chooser = toss.counters!.chooser as string;
        const hand = (t.fields.hand[chooser] || []).map(c => c.id);
        expect(act(t, 'SUBMIT_CHOICE', chooser, { answer: { discard: [] } }).error).toBeTruthy(); // must discard 1
        expect(act(t, 'SUBMIT_CHOICE', chooser, { answer: { discard: hand.slice(0, 2) } }).error).toBeTruthy(); // not 2
        const ok = act(t, 'SUBMIT_CHOICE', chooser, { answer: { discard: [hand[0]] } });
        expect(ok.error).toBeUndefined();
    });

    it('BATCHED: two copies on the stack each resolve their own draw-two-discard-one', () => {
        let s = makeState({
            hand: { player_1: [mtgCard('tc1', 'traumatic_critique'), mtgCard('tc2', 'traumatic_critique')] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island'), mtgCard('d3', 'island'), mtgCard('d4', 'island')] },
            battlefield: { player_2: [bear('v1'), bear('v2')], player_1: [] },
        });
        // Two X=2 casts: CCUR each → 8 chars.
        s = { ...s, counters: { ...s.counters, floating_mana: { player_1: 'CCURCCUR', player_2: '' } } } as MState;
        const c1 = act(s, 'CAST_SPELL', 'player_1', { cardId: 'tc1', x: 2, targets: ['v1'] });
        expect(c1.error).toBeUndefined();
        const c2 = act(c1.state, 'CAST_SPELL', 'player_1', { cardId: 'tc2', x: 2, targets: ['v2'] });
        expect(c2.error).toBeUndefined();
        s = drainStack(c2.state, answerToss);
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'v1')).toBe(false);
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'v2')).toBe(false); // both bolted dead
        // Two resolutions each drew 2 and discarded 1 → net +2 cards in hand.
        expect(s.fields.hand.player_1!.length).toBe(2);
        expect(s.fields.pending_choices.length).toBe(0);
    });
});
