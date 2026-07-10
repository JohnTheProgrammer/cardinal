// Per-card oracle test for The Wondrous Wasp, co-located with card.ts.
// Oracle: Flash, Flying. "Wasp's Sting — When The Wondrous Wasp enters, tap up
// to one target creature. It loses all abilities for as long as The Wondrous
// Wasp remains on the battlefield." (Tidebinder-style linked silence.)
import { MState, mtgCard, makeState, readyCreature, act, drainStack, MtgCardInstance } from '../../tests/harness.js';

describe('The Wondrous Wasp — enters: tap + linked silence', () => {
    const onField = (id: string, entityId: string, counters: Record<string, unknown>) =>
        ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;
    const soothe = (iid: string, src: string) =>
        ({ instanceId: iid, sourceInstanceId: src, sourceTemplateId: 'the_wondrous_wasp', kind: 'trigger', key: 'soothe', order: 0 });

    // Cast the Wasp (Flash) and resolve; its ETB posts the aim choice.
    const castWasp = (s: MState, answer?: (st: MState, pc: MtgCardInstance) => MState) => {
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'wasp' });
        expect(cast.error).toBeUndefined();
        let u = act(cast.state, 'EXCHANGE_PRIORITY', 'player_1').state;
        u = act(u, 'EXCHANGE_PRIORITY', 'player_2').state; // Wasp resolves → battlefield, ETB onto stack
        return drainStack(u, (st, pc) =>
            pc.entityId === 'the_wondrous_wasp_aim' && answer ? answer(st, pc) : null);
    };

    it("Wasp's Sting taps and silences the target; the Wasp records whom it silenced", () => {
        let s = makeState({
            floating: { player_1: 'CU', player_2: '' },
            hand: { player_1: [mtgCard('wasp', 'the_wondrous_wasp')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('foe', 'sedgemoor_witch')] },
        });
        s = castWasp(s, (st) => act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'foe' } }).state);
        const foe = s.fields.battlefield.player_2!.find(c => c.id === 'foe')!;
        expect(foe.counters!.tapped).toBe(true);
        expect(foe.counters!.abilitiesLost).toBe(true);
        const wasp = s.fields.battlefield.player_1!.find(c => c.id === 'wasp')!;
        expect(wasp.counters!.silenced).toBe('foe');
    });

    it('DECLINE arm: "up to one" — target null leaves the board untouched', () => {
        let s = makeState({
            floating: { player_1: 'CU', player_2: '' },
            hand: { player_1: [mtgCard('wasp', 'the_wondrous_wasp')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('foe', 'sedgemoor_witch')] },
        });
        s = castWasp(s, (st) => act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { target: null } }).state);
        const foe = s.fields.battlefield.player_2!.find(c => c.id === 'foe')!;
        expect(foe.counters!.tapped).toBe(false);
        expect(foe.counters!.abilitiesLost).toBeFalsy();
        const wasp = s.fields.battlefield.player_1!.find(c => c.id === 'wasp')!;
        expect(wasp.counters!.silenced).toBeUndefined();
    });

    it('rejects a non-creature aim target (validateAnswer)', () => {
        let s = makeState({
            floating: { player_1: 'CU', player_2: '' },
            hand: { player_1: [mtgCard('wasp', 'the_wondrous_wasp')], player_2: [] },
            battlefield: { player_1: [{ ...mtgCard('rock', 'sol_ring'), counters: { tapped: false } } as MtgCardInstance], player_2: [] },
        });
        const stalled = castWasp(s); // leave the aim choice pending
        expect(stalled.fields.pending_choices.some(c => c.entityId === 'the_wondrous_wasp_aim')).toBe(true);
        const bad = act(stalled, 'SUBMIT_CHOICE', 'player_1', { answer: { target: 'rock' } });
        expect(bad.error).toMatch(/not a creature/i);
    });

    it("the silence LIFTS when the Wasp leaves the battlefield (looks-back leave trigger)", () => {
        // Seed a stamped Wasp + a silenced foe with its soothe leave trigger
        // registered, then bolt the Wasp dead.
        let k = makeState({
            floating: { player_1: 'R', player_2: '' },
            hand: { player_1: [mtgCard('bolt', 'lightning_bolt')], player_2: [] },
            battlefield: {
                player_1: [onField('w', 'the_wondrous_wasp', { tapped: false, summoningSickness: false, damage: 0, silenced: 'foe' })],
                player_2: [onField('foe', 'sedgemoor_witch', { tapped: true, summoningSickness: false, damage: 0, abilitiesLost: true })],
            },
        });
        k = { ...k, effects: [soothe('so', 'w')] } as MState;
        const cast = act(k, 'CAST_SPELL', 'player_1', { cardId: 'bolt', targets: ['w'] });
        expect(cast.error).toBeUndefined();
        k = act(cast.state, 'EXCHANGE_PRIORITY', 'player_1').state;
        k = act(k, 'EXCHANGE_PRIORITY', 'player_2').state; // bolt resolves → Wasp dies → soothe fires
        k = drainStack(k);
        expect(k.fields.battlefield.player_1!.some(c => c.id === 'w')).toBe(false); // Wasp dead
        expect(k.fields.battlefield.player_2!.find(c => c.id === 'foe')!.counters!.abilitiesLost).toBe(false); // silence lifted
    });

    it('leave trigger is a no-op when the silenced creature is already gone (totality)', () => {
        // Wasp silences a foe, but the foe has since left; killing the Wasp
        // must not throw or touch a missing entity.
        let k = makeState({
            floating: { player_1: 'R', player_2: '' },
            hand: { player_1: [mtgCard('bolt', 'lightning_bolt')], player_2: [] },
            battlefield: {
                player_1: [onField('w', 'the_wondrous_wasp', { tapped: false, summoningSickness: false, damage: 0, silenced: 'ghost' })],
                player_2: [],
            },
        });
        k = { ...k, effects: [soothe('so', 'w')] } as MState;
        const cast = act(k, 'CAST_SPELL', 'player_1', { cardId: 'bolt', targets: ['w'] });
        expect(cast.error).toBeUndefined();
        k = act(cast.state, 'EXCHANGE_PRIORITY', 'player_1').state;
        const resolve = act(k, 'EXCHANGE_PRIORITY', 'player_2');
        expect(resolve.error).toBeUndefined(); // no throw on the missing 'ghost'
        k = drainStack(resolve.state);
        expect(k.fields.battlefield.player_1!.some(c => c.id === 'w')).toBe(false);
    });
});
