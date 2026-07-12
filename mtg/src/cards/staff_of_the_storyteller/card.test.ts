// Per-card oracle test for Staff of the Storyteller.
// "When this artifact enters, create a 1/1 white Spirit creature token with
//  flying. Whenever you create one or more creature tokens, put a story counter
//  on this artifact. {W}, {T}, Remove a story counter: Draw a card."
import { MState, mtgCard, makeState, act, drainStack, hasKeyword, isCreatureNow } from '../../tests/harness.js';

describe('Staff of the Storyteller — token making, story counters, draws', () => {
    // Cast the Staff for real so registerPrintedAbilities wires its triggers.
    const castStaff = (s: MState) => {
        let t = act(s, 'CAST_SPELL', 'player_1', { cardId: 'staff' }).state;
        t = act(t, 'EXCHANGE_PRIORITY', 'player_1').state;
        t = act(t, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves; ETB + follow-on chronicle onto the stack
        return drainStack(t);
    };
    const castResolve = (s: MState, cardId: string) => {
        const r = act(s, 'CAST_SPELL', 'player_1', { cardId });
        expect(r.error).toBeUndefined();
        let t = act(r.state, 'EXCHANGE_PRIORITY', 'player_1').state;
        t = act(t, 'EXCHANGE_PRIORITY', 'player_2').state;
        return drainStack(t);
    };
    const story = (s: MState) => (s.fields.battlefield.player_1!.find(c => c.id === 'staff')!.counters?.story as number | undefined) ?? 0;

    it('ETB makes a 1/1 flying Spirit token, and that token nets one story counter', () => {
        let s = makeState({ floating: { player_1: 'WW', player_2: '' }, hand: { player_1: [mtgCard('staff', 'staff_of_the_storyteller')], player_2: [] } });
        s = castStaff(s);
        const spirit = s.fields.battlefield.player_1!.find(c => c.entityId === 'spirit_token_11');
        expect(spirit).toBeDefined();
        expect(isCreatureNow(s, spirit!)).toBe(true);
        expect(hasKeyword(s, spirit!, 'flying')).toBe(true);
        expect(story(s)).toBe(1); // the Staff's own token triggered chronicle once
    });

    it('BATCHED (CR 603.2a): Lingering Souls makes TWO tokens in one event → exactly ONE counter', () => {
        let s = makeState({
            floating: { player_1: 'WWWWW', player_2: '' },
            hand: { player_1: [mtgCard('staff', 'staff_of_the_storyteller'), mtgCard('ls', 'lingering_souls')], player_2: [] },
        });
        s = castStaff(s); // story = 1 from the ETB Spirit
        s = castResolve(s, 'ls'); // creates two Spirit tokens in ONE creation event
        expect(s.fields.battlefield.player_1!.filter(c => c.entityId === 'spirit_token_11')).toHaveLength(3);
        expect(story(s)).toBe(2); // +1 for the whole batch, NOT +2 (coalesceBatch fix)
    });

    it('chronicle only counts YOUR creature TOKENS — a non-token creature adds nothing', () => {
        let s = makeState({
            floating: { player_1: 'WWWGG', player_2: '' },
            hand: { player_1: [mtgCard('staff', 'staff_of_the_storyteller'), mtgCard('bear', 'grizzly_bears')], player_2: [] },
        });
        s = castStaff(s); // story = 1
        s = castResolve(s, 'bear'); // a real (non-token) creature enters
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'bear')).toBe(true);
        expect(story(s)).toBe(1); // unchanged — not a token
    });

    it('{W}, {T}, remove a story counter: draws; and is unpayable at zero counters', () => {
        let s = makeState({
            floating: { player_1: 'WWW', player_2: '' },
            hand: { player_1: [mtgCard('staff', 'staff_of_the_storyteller')], player_2: [] },
            deck: { player_1: [mtgCard('top', 'island')], player_2: [] },
        });
        s = castStaff(s); // story = 1
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'staff', abilityKey: 'tell' });
        expect(r.error).toBeUndefined();
        s = r.state;
        expect(story(s)).toBe(0); // counter removed as a cost
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.hand.player_1!.some(c => c.id === 'top')).toBe(true); // drew a card
        // With no story counters left the ability can't be activated.
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'staff', abilityKey: 'tell' }).error)
            .toMatch(/story/i);
    });
});
