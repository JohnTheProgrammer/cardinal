// Per-card oracle test for Fire Covenant. Shared driver + toolkit come from the
// MTG test harness barrel (see src/dsls/mtg/tests/harness.ts).
import { MState, mtgCard, makeState, readyCreature, act, MtgCardInstance } from '../../tests/harness.js';

// {1}{B}{R} Instant — "As an additional cost to cast this spell, pay X life.
// Fire Covenant deals X damage divided as you choose among any number of target
// creatures." Divide is a post-resolution choice (Fury pattern), X-scaled.
const toChoice = (s: MState): MState => {
    let t = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
    t = act(t, 'EXCHANGE_PRIORITY', 'player_2').state; // Fire Covenant resolves → divide choice
    return t;
};
// Two ready creatures each with their own damage counter.
const bear = (id: string) => readyCreature(id, 'grizzly_bears') as MtgCardInstance;

describe('Fire Covenant — pay X life, divide X damage among creatures', () => {
    it('pays X life at cast and divides X across creatures (2 kills a 2/2, 1 marks a survivor)', () => {
        let s = makeState({
            floating: { player_1: '1BR', player_2: '' },
            hand: { player_1: [mtgCard('fc', 'fire_covenant')], player_2: [] },
            battlefield: { player_2: [bear('a'), readyCreature('b', 'worldspine_wurm')], player_1: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'fc', x: 3 });
        expect(cast.error).toBeUndefined();
        expect(cast.state.counters.health.player_1).toBe(17); // paid 3 life up front
        s = toChoice(cast.state);
        const divide = s.fields.pending_choices.find(c => c.entityId === 'fire_covenant_divide');
        expect(divide).toBeDefined();
        const done = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { division: { a: 2, b: 1 } } });
        expect(done.error).toBeUndefined();
        s = done.state;
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'a')).toBe(false); // 2/2 took 2 → dead
        expect(s.fields.battlefield.player_2!.find(c => c.id === 'b')!.counters!.damage).toBe(1);
    });

    it('BATCHED: X=4 split 2/2 across two 2/2s → both die from one resolution', () => {
        let s = makeState({
            floating: { player_1: '1BR', player_2: '' },
            hand: { player_1: [mtgCard('fc', 'fire_covenant')], player_2: [] },
            battlefield: { player_2: [bear('a'), bear('b')], player_1: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'fc', x: 4 });
        expect(cast.error).toBeUndefined();
        expect(cast.state.counters.health.player_1).toBe(16);
        s = toChoice(cast.state);
        const done = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { division: { a: 2, b: 2 } } });
        expect(done.error).toBeUndefined();
        s = done.state;
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'a')).toBe(false);
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'b')).toBe(false); // simultaneous batched deaths
        expect(s.fields.graveyard.player_2!.filter(c => c.id === 'a' || c.id === 'b')).toHaveLength(2);
    });

    it('the division must sum to exactly X', () => {
        let s = makeState({
            floating: { player_1: '1BR', player_2: '' },
            hand: { player_1: [mtgCard('fc', 'fire_covenant')], player_2: [] },
            battlefield: { player_2: [bear('a'), bear('b')], player_1: [] },
        });
        s = toChoice(act(s, 'CAST_SPELL', 'player_1', { cardId: 'fc', x: 3 }).state);
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { division: { a: 1, b: 1 } } }).error).toMatch(/sum to 3/i);
        const ok = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { division: { a: 3 } } });
        expect(ok.error).toBeUndefined();
        expect(ok.state.fields.battlefield.player_2!.some(c => c.id === 'a')).toBe(false);
    });

    it('empty universe: X paid but no creatures → no choice posted, resolves harmlessly (totality)', () => {
        let s = makeState({
            floating: { player_1: '1BR', player_2: '' },
            hand: { player_1: [mtgCard('fc', 'fire_covenant')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'fc', x: 3 });
        expect(cast.error).toBeUndefined();
        expect(cast.state.counters.health.player_1).toBe(17);
        s = toChoice(cast.state);
        expect(s.fields.pending_choices.some(c => c.entityId === 'fire_covenant_divide')).toBe(false);
        expect(s.fields.stack).toHaveLength(0);
    });

    it('X=0: nothing is paid and nothing happens', () => {
        let s = makeState({
            floating: { player_1: '1BR', player_2: '' },
            hand: { player_1: [mtgCard('fc', 'fire_covenant')], player_2: [] },
            battlefield: { player_2: [bear('a')], player_1: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'fc', x: 0 });
        expect(cast.error).toBeUndefined();
        expect(cast.state.counters.health.player_1).toBe(20); // paid 0 life
        s = toChoice(cast.state);
        expect(s.fields.pending_choices.some(c => c.entityId === 'fire_covenant_divide')).toBe(false);
        expect(s.fields.battlefield.player_2!.find(c => c.id === 'a')!.counters!.damage).toBe(0);
    });
});
