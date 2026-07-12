// Per-card oracle test for Superior Spider-Man.
// Oracle: "Mind Swap — You may have Superior Spider-Man enter as a copy of any
// creature card in a graveyard, except his name is Superior Spider-Man and he's
// a 4/4 Spider Human Hero in addition to his other types. When you do, exile
// that card."
import { MState, mtgCard, makeState, act, drainStack, calculatePower, calculateToughness, currentSubtypes } from '../../tests/harness.js';

// Cast Superior Spider-Man through the real entry path (so mind_swap registers
// and fires), then resolve until the mind_swap choice is posted.
const castSpidey = (s: MState): MState => {
    let t = act(s, 'CAST_SPELL', 'player_1', { cardId: 'ssm' }).state;
    t = act(t, 'EXCHANGE_PRIORITY', 'player_1').state;
    t = act(t, 'EXCHANGE_PRIORITY', 'player_2').state;
    return drainStack(t); // mind_swap ETB trigger resolves → posts the copy choice
};
const spidey = (s: MState) => s.fields.battlefield.player_1!.find(c => c.id === 'ssm')!;

describe('Superior Spider-Man — Mind Swap enter-as-a-copy', () => {
    it('enters as a copy of a graveyard creature (keeps his name/4-4/Spider Human Hero) and exiles it', () => {
        let s = makeState({
            floating: { player_1: 'UUBB', player_2: '' },
            hand: { player_1: [mtgCard('ssm', 'superior_spider_man')], player_2: [] },
            graveyard: { player_1: [mtgCard('bear', 'grizzly_bears')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
        });
        s = castSpidey(s);
        expect(s.fields.pending_choices[0]?.entityId).toBe('superior_spider_man_mind_swap');
        const res = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'bear' } });
        expect(res.error).toBeUndefined();
        s = drainStack(res.state);

        const c = spidey(s);
        expect(c.name).toBe('Superior Spider-Man'); // keepName override
        expect(calculatePower(s, c)).toBe(4);
        expect(calculateToughness(s, c)).toBe(4);
        // The copied Bear subtype comes through the copied template.
        expect(currentSubtypes(s, c)).toContain('Bear');
        expect(s.fields.exile.player_1!.some(x => x.id === 'bear')).toBe(true); // "exile that card"
        expect(s.fields.graveyard.player_1!.some(x => x.id === 'bear')).toBe(false);
    });

    // Oracle: he's "a 4/4 Spider Human Hero IN ADDITION to his other types."
    // becomeCopyOf writes the instance-level printed override
    // `subtypes: ['Bear','Spider','Human','Hero']`; currentSubtypes now reads
    // that instance value instance-FIRST (mirroring calculatePower's base), so
    // the added Spider/Human/Hero types come through.
    it('the copy is also Spider/Human/Hero (currentSubtypes reads the instance override)', () => {
        let s = makeState({
            floating: { player_1: 'UUBB', player_2: '' },
            hand: { player_1: [mtgCard('ssm', 'superior_spider_man')], player_2: [] },
            graveyard: { player_1: [mtgCard('bear', 'grizzly_bears')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
        });
        s = castSpidey(s);
        s = drainStack(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'bear' } }).state);
        expect(currentSubtypes(s, spidey(s))).toEqual(expect.arrayContaining(['Bear', 'Spider', 'Human', 'Hero']));
    });

    it('can copy a creature in an OPPONENT\'s graveyard', () => {
        let s = makeState({
            floating: { player_1: 'UUBB', player_2: '' },
            hand: { player_1: [mtgCard('ssm', 'superior_spider_man')], player_2: [] },
            graveyard: { player_1: [], player_2: [mtgCard('bear', 'grizzly_bears')] },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
        });
        s = castSpidey(s);
        const res = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'bear' } });
        expect(res.error).toBeUndefined();
        s = drainStack(res.state);
        expect(calculatePower(s, spidey(s))).toBe(4);
        expect(s.fields.exile.player_2!.some(x => x.id === 'bear')).toBe(true); // exiled to its owner's exile
    });

    it('the copy is a "may" — declining leaves a plain 4/4 Superior Spider-Man', () => {
        let s = makeState({
            floating: { player_1: 'UUBB', player_2: '' },
            hand: { player_1: [mtgCard('ssm', 'superior_spider_man')], player_2: [] },
            graveyard: { player_1: [mtgCard('bear', 'grizzly_bears')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
        });
        s = castSpidey(s);
        const res = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { decline: true } });
        expect(res.error).toBeUndefined();
        s = drainStack(res.state);
        const c = spidey(s);
        expect(c.name).toBe('Superior Spider-Man');
        expect(calculatePower(s, c)).toBe(4);
        expect(s.fields.graveyard.player_1!.some(x => x.id === 'bear')).toBe(true); // corpse untouched on decline
    });

    it('with no creature card in any graveyard, no choice is posted (stays a 4/4)', () => {
        let s = makeState({
            floating: { player_1: 'UUBB', player_2: '' },
            hand: { player_1: [mtgCard('ssm', 'superior_spider_man')], player_2: [] },
            graveyard: { player_1: [mtgCard('bolt', 'lightning_bolt')], player_2: [] }, // instant only
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
        });
        s = castSpidey(s);
        expect(s.fields.pending_choices).toHaveLength(0);
        const c = spidey(s);
        expect(calculatePower(s, c)).toBe(4);
        expect(calculateToughness(s, c)).toBe(4);
    });

    it('a noncreature graveyard card is not a legal Mind Swap choice', () => {
        let s = makeState({
            floating: { player_1: 'UUBB', player_2: '' },
            hand: { player_1: [mtgCard('ssm', 'superior_spider_man')], player_2: [] },
            graveyard: { player_1: [mtgCard('bear', 'grizzly_bears'), mtgCard('bolt', 'lightning_bolt')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
        });
        s = castSpidey(s);
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'bolt' } }).error).toMatch(/not a creature/i);
        // Totality: the decline arm is always available.
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { decline: true } }).error).toBeUndefined();
    });
});
