// Per-card oracle test for Subtlety.
// Oracle: Flash, Flying. ETB: choose up to one target creature/planeswalker
// spell; its owner puts it on the top or bottom of their library.
// Evoke — exile a blue card from your hand.
import { MState, mtgCard, makeState, act, drainStack } from '../../tests/harness.js';

/** player_1 casts a creature spell, then passes priority to player_2. */
const withCreatureOnStack = (): MState => {
    let s = makeState({
        floating: { player_1: 'GG', player_2: 'UUUU' },
        hand: { player_1: [mtgCard('bear', 'grizzly_bears')], player_2: [mtgCard('sub', 'subtlety'), mtgCard('opt', 'opt')] },
        deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island')], player_2: [] },
    });
    s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'bear' }).state; // creature spell on the stack
    s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state; // priority passes to player_2
    return s;
};

describe('Subtlety — flash ETB tuck of a creature/planeswalker spell + evoke', () => {
    it('flashed in, it tucks the targeted creature spell onto the TOP of its owner\'s library', () => {
        let s = withCreatureOnStack();
        const cast = act(s, 'CAST_SPELL', 'player_2', { cardId: 'sub' }); // flash
        expect(cast.error).toBeUndefined();
        s = drainStack(cast.state); // Subtlety resolves in, deflect trigger resolves → aim choice
        const aim = s.fields.pending_choices[0];
        expect(aim?.entityId).toBe('subtlety_aim');

        const aimRes = act(s, 'SUBMIT_CHOICE', 'player_2', { answer: { target: 'bear' } });
        expect(aimRes.error).toBeUndefined();
        s = aimRes.state;
        const tuck = s.fields.pending_choices[0];
        expect(tuck?.entityId).toBe('subtlety_tuck');
        expect(tuck!.counters!.chooser).toBe('player_1'); // the spell's OWNER decides

        const tuckRes = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { where: 'top' } });
        expect(tuckRes.error).toBeUndefined();
        s = drainStack(tuckRes.state);
        expect(s.fields.stack.some(c => c.id === 'bear')).toBe(false); // left the stack
        expect(s.fields.deck.player_1![0]!.id).toBe('bear'); // on top
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'sub')).toBe(true);
    });

    it('the owner may instead choose the BOTTOM of the library', () => {
        let s = withCreatureOnStack();
        s = drainStack(act(s, 'CAST_SPELL', 'player_2', { cardId: 'sub' }).state);
        s = act(s, 'SUBMIT_CHOICE', 'player_2', { answer: { target: 'bear' } }).state;
        const res = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { where: 'bottom' } });
        expect(res.error).toBeUndefined();
        s = drainStack(res.state);
        const deck = s.fields.deck.player_1!;
        expect(deck[deck.length - 1]!.id).toBe('bear'); // appended to the bottom
        expect(s.fields.stack.some(c => c.id === 'bear')).toBe(false);
    });

    it('"up to one" — declining the target lets the creature spell resolve normally', () => {
        let s = withCreatureOnStack();
        s = drainStack(act(s, 'CAST_SPELL', 'player_2', { cardId: 'sub' }).state);
        expect(s.fields.pending_choices[0]?.entityId).toBe('subtlety_aim');
        const res = act(s, 'SUBMIT_CHOICE', 'player_2', { answer: { target: null } });
        expect(res.error).toBeUndefined();
        s = drainStack(res.state);
        expect(s.fields.pending_choices).toHaveLength(0);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'bear')).toBe(true); // resolved onto the battlefield
    });

    it('with only a noncreature spell on the stack, the ETB finds no target (no aim choice)', () => {
        let s = makeState({
            floating: { player_1: 'R', player_2: 'UUUU' },
            hand: { player_1: [mtgCard('bolt', 'lightning_bolt')], player_2: [mtgCard('sub', 'subtlety')] },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'bolt', targets: ['player_2'] }).state; // instant, not a valid target
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        const cast = act(s, 'CAST_SPELL', 'player_2', { cardId: 'sub' });
        expect(cast.error).toBeUndefined();
        s = drainStack(cast.state);
        expect(s.fields.pending_choices.some(c => c.entityId === 'subtlety_aim')).toBe(false);
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'sub')).toBe(true);
    });

    it('BATCHED entry: evoked with a creature spell on the stack — it tucks AND sacrifices itself', () => {
        // Two entry triggers (deflect + evoke_sac) fire off ONE PERMANENT_ENTERED.
        let s = makeState({
            floating: { player_1: 'GG', player_2: '' },
            hand: { player_1: [mtgCard('bear', 'grizzly_bears')], player_2: [mtgCard('sub', 'subtlety'), mtgCard('opt', 'opt')] },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'bear' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        const cast = act(s, 'CAST_SPELL', 'player_2', { cardId: 'sub', method: 'evoke', payment: { exileFromHand: ['opt'] } });
        expect(cast.error).toBeUndefined();
        expect(cast.state.fields.exile.player_2!.some(c => c.id === 'opt')).toBe(true); // blue card pitched
        s = drainStack(cast.state);
        s = act(s, 'SUBMIT_CHOICE', 'player_2', { answer: { target: 'bear' } }).state;
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { where: 'top' } }).state;
        s = drainStack(s);
        expect(s.fields.deck.player_1![0]!.id).toBe('bear'); // deflect tucked it
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'sub')).toBe(true); // evoke sacrifice
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'sub')).toBe(false);
    });
});
