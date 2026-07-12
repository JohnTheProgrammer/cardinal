// Per-card oracle test for Grief. Oracle:
//   Menace
//   When this creature enters, target opponent reveals their hand. You choose a
//     nonland card from it. That player discards that card.
//   Evoke—Exile a black card from your hand.
import { MState, mtgCard, makeState, act, drainStack, MtgCardInstance } from '../../tests/harness.js';

function resolvePick(s: MState, card: string | null): MState {
    return drainStack(s, (st, pc) => pc.entityId === 'duress_pick'
        ? act(st, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { card } }).state : null);
}

describe('Grief — ETB coercive discard + Evoke', () => {
    it('hardcast: enters, forces a nonland discard, and stays on the battlefield', () => {
        let s = makeState({
            floating: { player_1: 'BBBB', player_2: '' },
            hand: { player_1: [mtgCard('grief', 'grief')], player_2: [mtgCard('bolt', 'lightning_bolt'), mtgCard('ld', 'mountain')] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'grief' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = resolvePick(s, 'bolt');
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'bolt')).toBe(true);          // discarded
        expect(s.fields.hand.player_2!.some(c => c.id === 'ld')).toBe(true);                 // land untouched
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'grief')).toBe(true);       // NOT sacrificed
    });

    // BATCHED: one PERMANENT_ENTERED fires BOTH Grief triggers (etb_seize +
    // evoke_sac) in a single settle pass — the discard must land AND the
    // creature must be sacrificed; neither firing may clobber the other.
    it('evoked: forces a discard THEN sacrifices itself (two triggers, one entry)', () => {
        let s = makeState({
            hand: { player_1: [mtgCard('grief', 'grief'), mtgCard('pitch', 'dark_ritual')],
                    player_2: [mtgCard('bolt', 'lightning_bolt'), mtgCard('ld', 'mountain')] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'grief', method: 'evoke', payment: { exileFromHand: ['pitch'] } });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = resolvePick(s, 'bolt');
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'bolt')).toBe(true);      // discard happened
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'grief')).toBe(true);     // evoke sacrifice
        expect(s.fields.exile.player_1!.some(c => c.id === 'pitch')).toBe(true);         // pitch cost exiled
    });

    it('opponent with only lands: the pick is answerable with a decline (nonland filter, totality)', () => {
        let s = makeState({
            floating: { player_1: 'BBBB', player_2: '' },
            hand: { player_1: [mtgCard('grief', 'grief')], player_2: [mtgCard('l1', 'mountain'), mtgCard('l2', 'mountain')] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'grief' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = resolvePick(s, null); // no nonland qualifies → decline
        expect(s.fields.hand.player_2).toHaveLength(2); // nothing discarded
        expect(s.fields.graveyard.player_2 || []).toHaveLength(0);
    });

    it('opponent with an empty hand: the pick still resolves with a decline', () => {
        let s = makeState({
            floating: { player_1: 'BBBB', player_2: '' },
            hand: { player_1: [mtgCard('grief', 'grief')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'grief' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = resolvePick(s, null);
        expect(s.fields.graveyard.player_2 || []).toHaveLength(0);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'grief')).toBe(true);
    });

    it('choosing a land is rejected — the discard must be a nonland', () => {
        let s = makeState({
            floating: { player_1: 'BBBB', player_2: '' },
            hand: { player_1: [mtgCard('grief', 'grief')], player_2: [mtgCard('bolt', 'lightning_bolt'), mtgCard('ld', 'mountain')] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'grief' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = drainStack(s); // resolve the ETB trigger off the stack → duress_pick becomes pending
        const pc = s.fields.pending_choices.find(c => c.entityId === 'duress_pick')!;
        const bad = act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { card: 'ld' } });
        expect(bad.error).toBeDefined();
    });
});
