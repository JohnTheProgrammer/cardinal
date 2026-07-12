// Per-card oracle test, co-located with the card def.
// Oracle: "You may put a creature card from your hand onto the battlefield.
// That creature gains haste. Sacrifice that creature at the beginning of the
// next end step." (Splice onto Arcane is vacuous in this pool.)
import { MState, mtgCard, makeState, act, passUntil, drainStack, hasKeyword } from '../../tests/harness.js';

const resolveTSABreach = (s: MState): MState => {
    let t = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
    return act(t, 'EXCHANGE_PRIORITY', 'player_2').state; // Breach resolves → pick choice
};

describe('Through the Breach — cheat-in with haste and end-step doom', () => {
    it('puts a creature onto the battlefield with haste', () => {
        let s = makeState({
            floating: { player_1: 'RCCCC', player_2: '' },
            hand: { player_1: [mtgCard('ttb', 'through_the_breach'), mtgCard('gb', 'grizzly_bears')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'ttb' });
        expect(cast.error).toBeUndefined();
        s = resolveTSABreach(cast.state);
        expect(s.fields.pending_choices[0]?.entityId).toBe('through_the_breach_pick');
        const pick = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'gb' } });
        expect(pick.error).toBeUndefined();
        s = pick.state;
        const gb = s.fields.battlefield.player_1!.find(c => c.id === 'gb')!;
        expect(gb).toBeDefined();
        expect(hasKeyword(s, gb, 'haste')).toBe(true);
    });

    it('sacrifices the cheated-in creature at the next end step', () => {
        let s = makeState({
            floating: { player_1: 'RCCCC', player_2: '' },
            hand: { player_1: [mtgCard('ttb', 'through_the_breach'), mtgCard('gb', 'grizzly_bears')], player_2: [] },
        });
        s = resolveTSABreach(act(s, 'CAST_SPELL', 'player_1', { cardId: 'ttb' }).state);
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'gb' } }).state;
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'gb')).toBe(true);
        s = passUntil(s, 'end');
        s = drainStack(s); // the doom delayed trigger resolves off the stack
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'gb')).toBe(false);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'gb')).toBe(true);
    });

    it('declining (card: null) puts nothing', () => {
        let s = makeState({
            floating: { player_1: 'RCCCC', player_2: '' },
            hand: { player_1: [mtgCard('ttb', 'through_the_breach'), mtgCard('gb', 'grizzly_bears')], player_2: [] },
        });
        s = resolveTSABreach(act(s, 'CAST_SPELL', 'player_1', { cardId: 'ttb' }).state);
        const dec = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: null } });
        expect(dec.error).toBeUndefined();
        s = dec.state;
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'gb')).toBe(false);
        expect(s.fields.hand.player_1!.some(c => c.id === 'gb')).toBe(true);
    });

    it('empty universe: no creature in hand posts no choice', () => {
        let s = makeState({
            floating: { player_1: 'RCCCC', player_2: '' },
            hand: { player_1: [mtgCard('ttb', 'through_the_breach')], player_2: [] },
        });
        s = resolveTSABreach(act(s, 'CAST_SPELL', 'player_1', { cardId: 'ttb' }).state);
        expect(s.fields.pending_choices).toHaveLength(0);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'ttb')).toBe(true);
    });

    it('BATCHED: two Breaches cheat in two creatures; both are sacrificed on ONE end step', () => {
        let s = makeState({
            floating: { player_1: 'RRCCCCCCCC', player_2: '' },
            hand: { player_1: [
                mtgCard('ttb1', 'through_the_breach'), mtgCard('ttb2', 'through_the_breach'),
                mtgCard('gb1', 'grizzly_bears'), mtgCard('gb2', 'grizzly_bears'),
            ], player_2: [] },
        });
        s = resolveTSABreach(act(s, 'CAST_SPELL', 'player_1', { cardId: 'ttb1' }).state);
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'gb1' } }).state;
        const cast2 = act(s, 'CAST_SPELL', 'player_1', { cardId: 'ttb2' });
        expect(cast2.error).toBeUndefined();
        s = resolveTSABreach(cast2.state);
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'gb2' } }).state;
        expect(s.fields.battlefield.player_1!.filter(c => c.id === 'gb1' || c.id === 'gb2')).toHaveLength(2);
        s = passUntil(s, 'end');
        s = drainStack(s); // two doom triggers on one END_STEP_BEGAN — distinct anchors
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'gb1' || c.id === 'gb2')).toBe(false);
        expect(s.fields.graveyard.player_1!.filter(c => c.id === 'gb1' || c.id === 'gb2')).toHaveLength(2);
    });
});
