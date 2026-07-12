// Per-card oracle test for Chain Lightning — "deals 3 damage to any target.
// Then that player or that permanent's controller may pay {R}{R}. If the player
// does, they may copy this spell and may choose a new target for that copy."
// Helpers come from the MTG test harness.
import { MState, makeState, mtgCard, readyCreature, act, MtgCardInstance } from '../../tests/harness.js';

describe('Chain Lightning', () => {
    const onField = (id: string, entityId: string, counters: Record<string, unknown> = { tapped: false, summoningSickness: false, damage: 0 }) =>
        ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;
    const resolveTop = (s: MState): MState => {
        // Pass priority until the (single) spell/copy on the stack resolves.
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        return s;
    };

    it('deals 3 to a player; that player is the one offered the {R}{R} chain; declining ends it', () => {
        let s = makeState({ floating: { player_1: 'R', player_2: '' },
            hand: { player_1: [mtgCard('cl', 'chain_lightning')], player_2: [] } });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'cl', targets: ['player_2'] }).state;
        s = resolveTop(s);
        expect(s.counters.health.player_2).toBe(17); // 3 dealt
        const choice = s.fields.pending_choices[0]!;
        expect(choice.entityId).toBe('chain_lightning_chain');
        expect(choice.counters!.chooser).toBe('player_2'); // the burned player
        const done = act(s, 'SUBMIT_CHOICE', 'player_2', { answer: { copy: null } });
        expect(done.error).toBeUndefined();
        s = done.state;
        expect(s.fields.pending_choices).toHaveLength(0);
        expect(s.counters.health.player_1).toBe(20); // no copy → no throwback
    });

    it("deals 3 to a creature; that permanent's controller is the one offered the chain", () => {
        let s = makeState({ floating: { player_1: 'R', player_2: '' },
            hand: { player_1: [mtgCard('cl', 'chain_lightning')], player_2: [] },
            battlefield: { player_2: [onField('crea', 'griselbrand')] } }); // 7/7, survives 3
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'cl', targets: ['crea'] }).state;
        s = resolveTop(s);
        expect(s.fields.battlefield.player_2!.find(c => c.id === 'crea')!.counters!.damage).toBe(3);
        expect(s.fields.pending_choices[0]!.counters!.chooser).toBe('player_2'); // the creature's controller
    });

    it('paying {R}{R} copies the spell at a new target; the copy resolves and deals 3', () => {
        let s = makeState({ floating: { player_1: 'R', player_2: 'RR' },
            hand: { player_1: [mtgCard('cl', 'chain_lightning')], player_2: [] } });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'cl', targets: ['player_2'] }).state;
        s = resolveTop(s);
        expect(s.counters.health.player_2).toBe(17);
        const pay = act(s, 'SUBMIT_CHOICE', 'player_2', { answer: { copy: { target: 'player_1' } } });
        expect(pay.error).toBeUndefined();
        s = pay.state;
        expect(s.counters.floating_mana.player_2).toBe(''); // {R}{R} spent
        expect(s.fields.stack.length).toBeGreaterThan(0);   // the copy is on the stack
        s = resolveTop(s);
        expect(s.counters.health.player_1).toBe(17); // the copy dealt 3 to the new target
    });

    it('totality: a chooser who cannot pay {R}{R} may only decline', () => {
        let s = makeState({ floating: { player_1: 'R', player_2: '' }, // p2 has no red mana
            hand: { player_1: [mtgCard('cl', 'chain_lightning')], player_2: [] } });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'cl', targets: ['player_2'] }).state;
        s = resolveTop(s);
        expect(act(s, 'SUBMIT_CHOICE', 'player_2', { answer: { copy: { target: 'player_1' } } }).error)
            .toMatch(/cannot pay/i);
        const decline = act(s, 'SUBMIT_CHOICE', 'player_2', { answer: { copy: null } });
        expect(decline.error).toBeUndefined();
        expect(decline.state.fields.pending_choices).toHaveLength(0);
    });

    it('the copy re-posts its OWN chain choice under a distinct id (uniq per spell instance, no clobber)', () => {
        let s = makeState({ floating: { player_1: 'R', player_2: 'RR' },
            hand: { player_1: [mtgCard('cl', 'chain_lightning')], player_2: [] } });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'cl', targets: ['player_2'] }).state;
        s = resolveTop(s);
        const firstChoiceId = s.fields.pending_choices[0]!.id;
        // p2 pays and copies back at p1.
        s = act(s, 'SUBMIT_CHOICE', 'player_2', { answer: { copy: { target: 'player_1' } } }).state;
        s = resolveTop(s); // copy resolves → 3 to p1, and its OWN chain choice is posted to p1
        const second = s.fields.pending_choices[0]!;
        expect(second.entityId).toBe('chain_lightning_chain');
        expect(second.counters!.chooser).toBe('player_1'); // now p1 is offered the chain
        expect(second.id).not.toBe(firstChoiceId);         // distinct choice id — no clobber
        // p1 can't pay {R}{R} → declines, chain ends.
        const done = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { copy: null } });
        expect(done.error).toBeUndefined();
        expect(done.state.fields.pending_choices).toHaveLength(0);
    });
});
