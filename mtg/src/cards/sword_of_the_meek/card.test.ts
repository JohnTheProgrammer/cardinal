import { MState, mtgCard, makeState, act, drainStack } from '../../tests/harness.js';

// A graveyard-resident (`inherited: true`) trigger — same shape as
// Vengevine/Squee, Goblin Nabob (see wave-10d-green-batch.test.ts) — needs its
// trigger row seeded directly on `state.effects`; a hand-built board never
// runs registerPrintedAbilities, so the row would otherwise never exist.
const meekTriggerRow = (swordId: string) =>
    ({ instanceId: `meek_${swordId}`, sourceInstanceId: swordId, sourceTemplateId: 'sword_of_the_meek', kind: 'trigger', key: 'meek_return', order: 0 });

describe('Sword of the Meek — graveyard-resident "you may return" on a 1/1 entering', () => {
    it('is OPTIONAL: when a 1/1 you control enters, it offers to return the Sword and attach it — declining leaves it in the graveyard', () => {
        let s: MState = makeState({
            hand: { player_1: [mtgCard('em', 'elvish_mystic')], player_2: [] }, // a printed 1/1
            graveyard: { player_1: [mtgCard('sw', 'sword_of_the_meek')], player_2: [] },
            floating: { player_1: 'G', player_2: '' },
        });
        s = { ...s, effects: [meekTriggerRow('sw')] } as MState;

        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'em' });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = drainStack(s, (st, pc) => pc.entityId === 'sword_of_the_meek_return'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { return: false } }).state : null);

        expect(s.fields.battlefield.player_1!.some(c => c.id === 'em')).toBe(true); // the 1/1 resolved
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'sw')).toBe(false); // declined — still in yard
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'sw')).toBe(true);
    });

    it('accepting returns it to the battlefield ALREADY ATTACHED to the 1/1 that triggered it', () => {
        let s: MState = makeState({
            hand: { player_1: [mtgCard('em', 'elvish_mystic')], player_2: [] },
            graveyard: { player_1: [mtgCard('sw', 'sword_of_the_meek')], player_2: [] },
            floating: { player_1: 'G', player_2: '' },
        });
        s = { ...s, effects: [meekTriggerRow('sw')] } as MState;

        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'em' });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = drainStack(s, (st, pc) => pc.entityId === 'sword_of_the_meek_return'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { return: true } }).state : null);

        const sword = s.fields.battlefield.player_1!.find(c => c.id === 'sw');
        expect(sword).toBeDefined();
        expect(sword!.counters?.attachedTo).toBe('em');
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'sw')).toBe(false);
    });

    it("does NOT fire for a 2/2 (not a 1/1) entering", () => {
        let s: MState = makeState({
            hand: { player_1: [mtgCard('gb', 'grizzly_bears')], player_2: [] },
            graveyard: { player_1: [mtgCard('sw', 'sword_of_the_meek')], player_2: [] },
            floating: { player_1: '1G', player_2: '' },
        });
        s = { ...s, effects: [meekTriggerRow('sw')] } as MState;

        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'gb' });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = drainStack(s);
        expect(s.fields.pending_choices).toHaveLength(0); // no "return" offer for a non-1/1
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'sw')).toBe(true);
    });
});
