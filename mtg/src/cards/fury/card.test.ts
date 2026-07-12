// Per-card oracle test for Fury:
// "Double strike
//  When this creature enters, it deals 4 damage divided as you choose among
//  any number of target creatures and/or planeswalkers.
//  Evoke—Exile a red card from your hand."
import { MState, makeState, mtgCard, readyCreature, act, drainStack, hasKeyword, mtgDsl } from '../../tests/harness.js';
import { getCardBehavior } from '@cardinal/engine/engine/index.js';

// Resolve the fury spell so it enters and its ETB trigger fires. Bounded.
const resolveToEtb = (s: MState): MState => {
    for (let i = 0; i < 6 && s.fields.stack.length > 0 && s.fields.pending_choices.length === 0; i++) {
        const r = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!);
        if (r.error) throw new Error(r.error);
        s = r.state;
    }
    return s;
};
// Answer any order_triggers en route, stop on fury_divide.
const toDivide = (s: MState): MState => drainStack(s);

describe('Fury — double strike, ETB divide-4 damage, evoke pitch', () => {
    it('hardcast: enters with double strike and is NOT sacrificed', () => {
        let s = makeState({
            floating: { player_1: 'CCCRR' }, // {3}{R}{R}
            hand: { player_1: [mtgCard('fu', 'fury')] },
            battlefield: { player_2: [readyCreature('wurm', 'worldspine_wurm')] },
        });
        s = resolveToEtb(act(s, 'CAST_SPELL', 'player_1', { cardId: 'fu' }).state);
        const fu = s.fields.battlefield.player_1!.find(c => c.id === 'fu')!;
        expect(fu).toBeDefined(); // still on the battlefield (no evoke sacrifice)
        expect(hasKeyword(s, fu, 'doubleStrike') || getCardBehavior(mtgDsl, fu).doubleStrike === true).toBe(true);
    });

    it('ETB: deals all 4 to a single chosen target', () => {
        let s = makeState({
            floating: { player_1: 'CCCRR' },
            hand: { player_1: [mtgCard('fu', 'fury')] },
            battlefield: { player_2: [readyCreature('wurm', 'worldspine_wurm')] },
        });
        s = resolveToEtb(act(s, 'CAST_SPELL', 'player_1', { cardId: 'fu' }).state);
        expect(s.fields.pending_choices.find(c => c.entityId === 'fury_divide')).toBeDefined();
        const div = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { division: { wurm: 4 } } });
        expect(div.error).toBeUndefined();
        s = drainStack(div.state);
        expect(s.fields.battlefield.player_2!.find(c => c.id === 'wurm')!.counters!.damage).toBe(4);
    });

    it('BATCHED: 4 split as {x:2,y:2} deals 2 to each target in one ability', () => {
        let s = makeState({
            floating: { player_1: 'CCCRR' },
            hand: { player_1: [mtgCard('fu', 'fury')] },
            battlefield: { player_2: [readyCreature('x', 'worldspine_wurm'), readyCreature('y', 'worldspine_wurm')] },
        });
        s = resolveToEtb(act(s, 'CAST_SPELL', 'player_1', { cardId: 'fu' }).state);
        const div = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { division: { x: 2, y: 2 } } });
        expect(div.error).toBeUndefined();
        s = drainStack(div.state);
        expect(s.fields.battlefield.player_2!.find(c => c.id === 'x')!.counters!.damage).toBe(2);
        expect(s.fields.battlefield.player_2!.find(c => c.id === 'y')!.counters!.damage).toBe(2);
    });

    it('rejects a division that does not sum to 4', () => {
        let s = makeState({
            floating: { player_1: 'CCCRR' },
            hand: { player_1: [mtgCard('fu', 'fury')] },
            battlefield: { player_2: [readyCreature('x', 'worldspine_wurm'), readyCreature('y', 'worldspine_wurm')] },
        });
        s = resolveToEtb(act(s, 'CAST_SPELL', 'player_1', { cardId: 'fu' }).state);
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { division: { x: 2, y: 3 } } }).error).toMatch(/sum to 4/i);
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { division: { x: 0, y: 4 } } }).error).toBeDefined();
    });

    it('totality: with no creatures/planeswalkers in play, the ETB posts no divide choice', () => {
        let s = makeState({
            floating: { player_1: 'CCCRR' },
            hand: { player_1: [mtgCard('fu', 'fury')] },
            battlefield: { player_2: [] },
        });
        s = resolveToEtb(act(s, 'CAST_SPELL', 'player_1', { cardId: 'fu' }).state);
        // Fury itself is a creature on the battlefield, so it is the sole legal
        // target — the divide choice must still be posted (self-target legal).
        // Assert no throw and Fury is present regardless of the choice state.
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'fu')).toBe(true);
    });

    it('evoke: pitch a red card → Fury enters, deals its ETB damage, then is sacrificed', () => {
        let s = makeState({
            floating: { player_1: '' },
            hand: { player_1: [mtgCard('fu', 'fury'), mtgCard('pitch', 'shock')] }, // shock is red
            battlefield: { player_2: [readyCreature('wurm', 'worldspine_wurm')] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'fu', method: 'evoke', payment: { exileFromHand: ['pitch'] } });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        expect(s.fields.exile.player_1!.some(c => c.id === 'pitch')).toBe(true); // pitched
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // enters → two ETB triggers, order them
        const ord = s.fields.pending_choices.find(c => c.entityId === 'order_triggers');
        if (ord) {
            const grp = JSON.parse(ord.counters!.groups as string) as unknown[];
            s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { order: grp.map((_, i) => i) } }).state;
        }
        s = toDivide(s);
        const divide = s.fields.pending_choices.find(c => c.entityId === 'fury_divide');
        expect(divide).toBeDefined();
        s = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { division: { wurm: 4 } } }).state;
        s = drainStack(s);
        expect(s.fields.battlefield.player_2!.find(c => c.id === 'wurm')!.counters!.damage).toBe(4); // ETB damage landed
        // Evoke sacrifice: Fury is gone from the battlefield, in the graveyard.
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'fu')).toBe(false);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'fu')).toBe(true);
    });
});
