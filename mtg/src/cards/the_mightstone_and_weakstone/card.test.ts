// Per-card oracle test for The Mightstone and Weakstone, co-located with card.ts.
// Oracle: "When [it] enters, choose one — • Draw two cards. • Target creature
// gets -5/-5 until end of turn. {T}: Add {C}{C}. This mana can't be spent to
// cast nonartifact spells."
import { MState, mtgCard, makeState, readyCreature, act, drainStack, MtgCardInstance } from '../../tests/harness.js';

describe('The Mightstone and Weakstone — modal ETB + restricted {C}{C}', () => {
    // Cast the artifact ({5}) and resolve; the ETB posts the mode choice.
    const enter = (s: MState, answer?: (st: MState, pc: MtgCardInstance) => MState) => {
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'stone' });
        expect(cast.error).toBeUndefined();
        let u = act(cast.state, 'EXCHANGE_PRIORITY', 'player_1').state;
        u = act(u, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves → battlefield, ETB onto stack
        return drainStack(u, (st, pc) =>
            pc.entityId === 'the_mightstone_and_weakstone_mode' && answer ? answer(st, pc) : null);
    };

    it('mode "draw" draws two cards', () => {
        let s = makeState({
            floating: { player_1: 'CCCCC', player_2: '' },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island'), mtgCard('d3', 'island')], player_2: [] },
            hand: { player_1: [mtgCard('stone', 'the_mightstone_and_weakstone')], player_2: [] },
        });
        s = enter(s, (st) => act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { mode: 'draw' } }).state);
        expect(s.fields.hand.player_1!).toHaveLength(2);
    });

    it('mode "draw" is available even with no creatures on the board (totality)', () => {
        let s = makeState({
            floating: { player_1: 'CCCCC', player_2: '' },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island')], player_2: [] },
            hand: { player_1: [mtgCard('stone', 'the_mightstone_and_weakstone')], player_2: [] },
        });
        s = enter(s, (st) => act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { mode: 'draw' } }).state);
        expect(s.fields.hand.player_1!).toHaveLength(2);
    });

    it('mode "weaken" gives a creature -5/-5 until end of turn — a 2/2 dies', () => {
        let s = makeState({
            floating: { player_1: 'CCCCC', player_2: '' },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
            hand: { player_1: [mtgCard('stone', 'the_mightstone_and_weakstone')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('bear', 'grizzly_bears')] },
        });
        s = enter(s, (st) => act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { mode: 'weaken', target: 'bear' } }).state);
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'bear')).toBe(false); // -5/-5 → dead
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'bear')).toBe(true);
    });

    it('mode "weaken" rejects a non-creature / missing target (validateAnswer)', () => {
        let s = makeState({
            floating: { player_1: 'CCCCC', player_2: '' },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
            hand: { player_1: [mtgCard('stone', 'the_mightstone_and_weakstone')], player_2: [] },
        });
        const stalled = enter(s); // leave the mode choice pending
        expect(stalled.fields.pending_choices.some(c => c.entityId === 'the_mightstone_and_weakstone_mode')).toBe(true);
        expect(act(stalled, 'SUBMIT_CHOICE', 'player_1', { answer: { mode: 'weaken', target: 'nobody' } }).error)
            .toMatch(/not a creature/i);
        // The draw mode remains a legal answer, so the choice is satisfiable.
        const ok = act(stalled, 'SUBMIT_CHOICE', 'player_1', { answer: { mode: 'draw' } });
        expect(ok.error).toBeUndefined();
    });

    it('{T} adds {C}{C} to the artifact-restricted pool and taps the stone', () => {
        let s = makeState({
            battlefield: { player_1: [{ ...mtgCard('stone', 'the_mightstone_and_weakstone'), counters: { tapped: false, summoningSickness: false } } as MtgCardInstance], player_2: [] },
        });
        const a = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'stone', abilityKey: 'stones' });
        expect(a.error).toBeUndefined();
        s = a.state;
        expect(s.counters.floating_mana_artifact.player_1).toBe('CC'); // restricted pool
        expect(s.counters.floating_mana.player_1).toBe('');            // NOT the general pool
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'stone')!.counters!.tapped).toBe(true);
    });
});
