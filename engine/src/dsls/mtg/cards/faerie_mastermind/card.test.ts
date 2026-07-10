// Per-card oracle test, co-located with the card def (the tier-split target
// shape: a card's behavior is verified next to its `card.ts`). Shared driver
// helpers come from the MTG test harness; nothing here is card-specific plumbing.
import { MState, makeState, mtgCard, readyCreature, act, drainStack } from '../../tests/harness.js';

describe('Faerie Mastermind — the second-draw trigger', () => {
    it("fires when an opponent draws their second card in a turn, once per turn", () => {
        // p2 flashes in a Mastermind during p1's main; p1 then draws twice via two Opts.
        let s = makeState({
            floating: { player_1: 'UU', player_2: '1U' },
            hand: { player_1: [mtgCard('o1', 'opt'), mtgCard('o2', 'opt')], player_2: [mtgCard('fm', 'faerie_mastermind')] },
            deck: { player_1: [mtgCard('pd1', 'island'), mtgCard('pd2', 'island'), mtgCard('pd3', 'island')],
                    player_2: [mtgCard('qd1', 'mountain'), mtgCard('qd2', 'mountain')] },
        });
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'CAST_SPELL', 'player_2', { cardId: 'fm' }).state; // flash
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state; // resolves to p2's battlefield
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'fm')).toBe(true);

        const castOptAndScryKeep = (state: MState, optId: string) => {
            let t = act(state, 'CAST_SPELL', 'player_1', { cardId: optId }).state;
            t = act(t, 'EXCHANGE_PRIORITY', 'player_1').state;
            t = act(t, 'EXCHANGE_PRIORITY', 'player_2').state;   // opt resolves → scry choice
            return act(t, 'SUBMIT_CHOICE', 'player_1', { answer: { toBottom: false } }).state; // draw
        };

        s = castOptAndScryKeep(s, 'o1'); // p1's first draw this turn
        expect(s.counters.cards_drawn_this_turn.player_1).toBe(1);
        expect(s.fields.hand.player_2).toHaveLength(0); // trigger silent

        s = castOptAndScryKeep(s, 'o2'); // p1's SECOND draw → Mastermind fires
        s = drainStack(s); // the second-draw trigger now resolves off the stack (CR 603.3)
        expect(s.counters.cards_drawn_this_turn.player_1).toBe(2);
        expect(s.fields.hand.player_2).toHaveLength(1); // p2 drew off the trigger
        expect(s.counters.cards_drawn_this_turn.player_2).toBe(1);
    });

    // REGRESSION (seat-fuzzer mtg-s10-m0 step 319): an IMMEDIATE blink
    // (Ephemerate exiles + returns under the SAME instance id in ONE settle
    // batch) re-runs the battlefield-entry chokepoint with no boundary sweep in
    // between, so the previous life's `second_draw` trigger row was still live
    // when registerPrintedAbilities re-minted it → `ADD_EFFECT ... already
    // exists` crash on a plain EXCHANGE_PRIORITY. The re-entry is the BATCH
    // (moveEntity(exile) + entry siblings); the fix retires the prior life's
    // source rows before re-registration. Assert: no throw, exactly ONE
    // trigger row survives, and it fires exactly ONCE per real second draw.
    it('survives an immediate blink (Ephemerate) and still fires exactly once', () => {
        let s = makeState({
            floating: { player_1: 'UU', player_2: '1UW' },
            hand: { player_1: [mtgCard('o1', 'opt'), mtgCard('o2', 'opt')],
                    player_2: [mtgCard('fm', 'faerie_mastermind'), mtgCard('eph', 'ephemerate')] },
            deck: { player_1: [mtgCard('pd1', 'island'), mtgCard('pd2', 'island'), mtgCard('pd3', 'island')],
                    player_2: [mtgCard('qd1', 'mountain'), mtgCard('qd2', 'mountain')] },
        });
        const rows = (t: MState) => (t.effects ?? []).filter(e => e.instanceId === 'second_draw_fm');

        // p2 flashes in Faerie Mastermind through the REAL entry path so its
        // second_draw trigger row is actually registered (a hand-built board
        // never runs registerPrintedAbilities — hence the flash-in).
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state; // pass to p2
        s = act(s, 'CAST_SPELL', 'player_2', { cardId: 'fm' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state; // FM resolves onto p2's battlefield
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'fm')).toBe(true);
        expect(rows(s)).toHaveLength(1); // registered once on entry

        // p2 blinks their own Faerie Mastermind at instant speed. Its resolution
        // is the exile+return batch that used to double-register and crash.
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state; // pass to p2
        const cast = act(s, 'CAST_SPELL', 'player_2', { cardId: 'eph', targets: ['fm'] });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        const resolve = act(s, 'EXCHANGE_PRIORITY', 'player_1'); // Ephemerate resolves → blink
        expect(resolve.error).toBeUndefined(); // no ADD_EFFECT collision
        s = resolve.state;
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'fm')).toBe(true); // returned
        expect(rows(s)).toHaveLength(1); // exactly one trigger row — not doubled

        // Now drive p1's second draw: the re-entered Mastermind must fire ONCE.
        const castOptAndScryKeep = (state: MState, optId: string) => {
            let t = act(state, 'CAST_SPELL', 'player_1', { cardId: optId }).state;
            t = act(t, 'EXCHANGE_PRIORITY', 'player_1').state;
            t = act(t, 'EXCHANGE_PRIORITY', 'player_2').state;
            return act(t, 'SUBMIT_CHOICE', 'player_1', { answer: { toBottom: false } }).state;
        };
        s = castOptAndScryKeep(s, 'o1'); // p1's first draw
        expect(s.fields.hand.player_2).toHaveLength(0); // trigger silent on the first
        s = castOptAndScryKeep(s, 'o2'); // p1's SECOND draw → Mastermind fires
        s = drainStack(s);
        expect(s.counters.cards_drawn_this_turn.player_1).toBe(2);
        expect(s.fields.hand.player_2).toHaveLength(1); // fired EXACTLY once (not twice)
        expect(s.counters.cards_drawn_this_turn.player_2).toBe(1);
    });
});

describe('Faerie Mastermind — {3}{U}: each player draws a card', () => {
    it('BATCHED: one activation draws a card for EACH player as sibling draws', () => {
        let s = makeState({
            floating: { player_1: 'UUUU', player_2: '' }, // four blue pays {3}{U}
            battlefield: { player_1: [readyCreature('fm', 'faerie_mastermind')], player_2: [] },
            deck: { player_1: [mtgCard('p1d', 'island')], player_2: [mtgCard('p2d', 'mountain')] },
        });
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'fm', abilityKey: 'refresh' });
        expect(res.error).toBeUndefined();
        s = res.state;
        expect(s.counters.floating_mana.player_1).toBe(''); // {3}{U} consumed all four
        s = drainStack(s); // the ability resolves off the stack (CR 603.3)
        expect(s.fields.hand.player_1!.map(c => c.id)).toEqual(['p1d']);
        expect(s.fields.hand.player_2!.map(c => c.id)).toEqual(['p2d']); // the opponent draws too
    });
});
