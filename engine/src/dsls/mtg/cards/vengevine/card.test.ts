// Per-card oracle test for Vengevine:
//   Haste
//   "Whenever you cast a spell, if it's the second creature spell you cast this
//    turn, you may return this card from your graveyard to the battlefield."
import { MState, mtgCard, makeState, act, drainStack, MtgCardInstance } from '../../tests/harness.js';

// The graveyard-resident trigger row a real board gets from registerPrintedAbilities.
const resurgeRow = (iid: string, src: string, order: number) =>
    ({ instanceId: iid, sourceInstanceId: src, sourceTemplateId: 'vengevine', kind: 'trigger', key: 'resurgence', order });

// Cast a Basking Rootwalla ({G}); pass priority to resolve it (and any
// resurgence trigger it queued), answering each `vengevine_rise` via `rise`.
const castCreatureAndResolve = (s: MState, cardId: string, rise: boolean): MState => {
    const c = act(s, 'CAST_SPELL', 'player_1', { cardId });
    if (c.error) throw new Error(c.error);
    return drainStack(c.state, (st, pc) =>
        pc.entityId === 'vengevine_rise' ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { rise } }).state : null);
};

describe('Vengevine — return on the second creature spell of the turn', () => {
    it('the SECOND creature spell offers the return; accepting puts it onto the battlefield', () => {
        let s = makeState({
            floating: { player_1: 'GG', player_2: '' },
            hand: { player_1: [mtgCard('c1', 'basking_rootwalla'), mtgCard('c2', 'basking_rootwalla')], player_2: [] },
            graveyard: { player_1: [mtgCard('v', 'vengevine')], player_2: [] },
        });
        s = { ...s, effects: [resurgeRow('r', 'v', 0)] } as MState;

        s = castCreatureAndResolve(s, 'c1', true); // first creature — silent
        expect(s.counters.creature_spells_cast_this_turn.player_1).toBe(1);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'v')).toBe(false);

        s = castCreatureAndResolve(s, 'c2', true); // second creature — offer & accept
        expect(s.counters.creature_spells_cast_this_turn.player_1).toBe(2);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'v')).toBe(true);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'v')).toBe(false);
    });

    it('declining the "may" leaves Vengevine in the graveyard', () => {
        let s = makeState({
            floating: { player_1: 'GG', player_2: '' },
            hand: { player_1: [mtgCard('c1', 'basking_rootwalla'), mtgCard('c2', 'basking_rootwalla')], player_2: [] },
            graveyard: { player_1: [mtgCard('v', 'vengevine')], player_2: [] },
        });
        s = { ...s, effects: [resurgeRow('r', 'v', 0)] } as MState;
        s = castCreatureAndResolve(s, 'c1', false);
        s = castCreatureAndResolve(s, 'c2', false); // decline the return
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'v')).toBe(true);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'v')).toBe(false);
    });

    it('BATCHED: two Vengevines in the graveyard both return on one second-creature cast', () => {
        let s = makeState({
            floating: { player_1: 'GG', player_2: '' },
            hand: { player_1: [mtgCard('c1', 'basking_rootwalla'), mtgCard('c2', 'basking_rootwalla')], player_2: [] },
            graveyard: { player_1: [mtgCard('v1', 'vengevine'), mtgCard('v2', 'vengevine')], player_2: [] },
        });
        s = { ...s, effects: [resurgeRow('r1', 'v1', 0), resurgeRow('r2', 'v2', 1)] } as MState;
        s = castCreatureAndResolve(s, 'c1', true); // first creature
        s = castCreatureAndResolve(s, 'c2', true); // second — BOTH may return
        const field = s.fields.battlefield.player_1!.map(c => c.id);
        expect(field).toContain('v1');
        expect(field).toContain('v2');
        expect(s.fields.graveyard.player_1!.filter(c => c.entityId === 'vengevine')).toHaveLength(0);
    });

    it('a NONCREATURE spell cast after the second creature does not re-fire the return', () => {
        let s = makeState({
            floating: { player_1: 'GGU', player_2: '' },
            hand: { player_1: [mtgCard('c1', 'basking_rootwalla'), mtgCard('c2', 'basking_rootwalla'), mtgCard('o', 'opt')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
            graveyard: { player_1: [mtgCard('v', 'vengevine')], player_2: [] },
        });
        s = { ...s, effects: [resurgeRow('r', 'v', 0)] } as MState;
        s = castCreatureAndResolve(s, 'c1', false);
        s = castCreatureAndResolve(s, 'c2', false); // fired once, declined → still in graveyard
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'v')).toBe(true);

        // Now cast Opt (noncreature). creature_spells count stays 2, but the cast
        // spell is not a creature → no return offer.
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'o' });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        expect(s.fields.pending_choices.some(c => c.entityId === 'vengevine_rise')).toBe(false);
        // resolve Opt's own scry+draw so nothing is left dangling
        s = drainStack(s, (st, pc) => pc.entityId.includes('scry')
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { toBottom: false } }).state : null);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'v')).toBe(true); // never returned
    });

    it('the THIRD creature spell (count 3) does not re-offer the return', () => {
        let s = makeState({
            floating: { player_1: 'GGG', player_2: '' },
            hand: { player_1: [mtgCard('c1', 'basking_rootwalla'), mtgCard('c2', 'basking_rootwalla'), mtgCard('c3', 'basking_rootwalla')], player_2: [] },
            graveyard: { player_1: [mtgCard('v', 'vengevine')], player_2: [] },
        });
        s = { ...s, effects: [resurgeRow('r', 'v', 0)] } as MState;
        s = castCreatureAndResolve(s, 'c1', false);
        s = castCreatureAndResolve(s, 'c2', false); // second — offered (declined)
        const c3 = act(s, 'CAST_SPELL', 'player_1', { cardId: 'c3' }); // third — count 3, not 2
        expect(c3.error).toBeUndefined();
        s = drainStack(c3.state, (st, pc) =>
            pc.entityId === 'vengevine_rise' ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { rise: true } }).state : null);
        expect(s.counters.creature_spells_cast_this_turn.player_1).toBe(3);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'v')).toBe(true); // no offer at 3
    });
});
