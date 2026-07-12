// Per-card oracle test, co-located with the card def.
// Oracle: "Offspring {4}. When this creature enters, look at the top four
// cards of your library. You may reveal a noncreature, nonland card from among
// them and put it into your hand. Put the rest on the bottom of your library
// in a random order."
import { MState, mtgCard, makeState, act, drainStack, MtgCardInstance } from '../../tests/harness.js';

const digDeck = () => [
    mtgCard('bolt', 'lightning_bolt'), // top: noncreature nonland
    mtgCard('isl', 'island'),          // land
    mtgCard('gb', 'grizzly_bears'),    // creature
    mtgCard('sol', 'sol_ring'),        // noncreature nonland (artifact)
    mtgCard('extra', 'island'),
];

const answerPick = (card: string | null) =>
    (st: MState, pc: MtgCardInstance): MState | null =>
        pc.entityId === 'thundertrap_trainer_pick'
            ? act(st, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { card } }).state
            : null;

const castResolve = (s: MState, options?: string[]) => {
    let t = act(s, 'CAST_SPELL', 'player_1', { cardId: 'tt', ...(options ? { options } : {}) });
    expect(t.error).toBeUndefined();
    t = act(t.state, 'EXCHANGE_PRIORITY', 'player_1');
    t = act(t.state, 'EXCHANGE_PRIORITY', 'player_2'); // resolves onto battlefield → ETB triggers
    return t.state;
};

describe('Thundertrap Trainer — offspring + dig-four ETB', () => {
    it('dig-four reveals a noncreature nonland to hand; the rest go to the bottom', () => {
        let s = makeState({
            floating: { player_1: 'UC', player_2: '' },
            hand: { player_1: [mtgCard('tt', 'thundertrap_trainer')], player_2: [] },
            deck: { player_1: digDeck(), player_2: [] },
        });
        s = drainStack(castResolve(s), answerPick('bolt'));
        expect(s.fields.hand.player_1!.some(c => c.id === 'bolt')).toBe(true);
        // The other three looked-at cards are no longer on top (bottomed).
        expect(s.fields.deck.player_1!.slice(0, 3).map(c => c.id)).not.toContain('isl');
        expect(s.fields.pending_choices).toHaveLength(0);
    });

    it('a creature/land cannot be taken (validation) but declining is legal', () => {
        let s = makeState({
            floating: { player_1: 'UC', player_2: '' },
            hand: { player_1: [mtgCard('tt', 'thundertrap_trainer')], player_2: [] },
            deck: { player_1: digDeck(), player_2: [] },
        });
        s = drainStack(castResolve(s)); // drain the stack; stops at the pick choice
        const pc = s.fields.pending_choices.find(c => c.entityId === 'thundertrap_trainer_pick')!;
        expect(pc).toBeDefined();
        // Taking the creature is rejected.
        const bad = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'gb' } });
        expect(bad.error).toMatch(/creature or land/i);
        // Declining bottoms all four; nothing enters hand from the dig.
        const dec = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: null } });
        expect(dec.error).toBeUndefined();
        s = dec.state;
        expect(s.fields.hand.player_1!.some(c => ['bolt', 'sol', 'isl', 'gb'].includes(c.id))).toBe(false);
    });

    it('offspring {4} mints a 1/1 token copy on entry', () => {
        let s = makeState({
            floating: { player_1: 'UCCCCC', player_2: '' },
            hand: { player_1: [mtgCard('tt', 'thundertrap_trainer')], player_2: [] },
            deck: { player_1: digDeck(), player_2: [] },
        });
        // Both the original and the offspring copy have a dig ETB; answer every
        // pick by declining so the stack fully drains.
        s = drainStack(castResolve(s, ['offspring']), answerPick(null));
        const copies = s.fields.battlefield.player_1!.filter(c => c.entityId === 'thundertrap_trainer' && c.id !== 'tt');
        expect(copies.length).toBeGreaterThanOrEqual(1);
        const tok = copies.find(c => (c as { isToken?: boolean }).isToken) as MtgCardInstance | undefined;
        expect(tok).toBeDefined();
    });

    it('no offspring option → no token, dig only', () => {
        let s = makeState({
            floating: { player_1: 'UC', player_2: '' },
            hand: { player_1: [mtgCard('tt', 'thundertrap_trainer')], player_2: [] },
            deck: { player_1: digDeck(), player_2: [] },
        });
        s = drainStack(castResolve(s), answerPick('bolt'));
        expect(s.fields.battlefield.player_1!.filter(c => c.entityId === 'thundertrap_trainer')).toHaveLength(1);
    });

    it('empty library: dig posts no choice and does not throw', () => {
        let s = makeState({
            floating: { player_1: 'UC', player_2: '' },
            hand: { player_1: [mtgCard('tt', 'thundertrap_trainer')], player_2: [] },
            deck: { player_1: [], player_2: [] },
        });
        s = drainStack(castResolve(s));
        expect(s.fields.pending_choices).toHaveLength(0);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'tt')).toBe(true);
    });
});
