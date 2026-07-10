// Per-card oracle test for Torsten, Founder of Benalia. Oracle:
//   When Torsten enters, reveal the top seven cards of your library. Put any
//   number of creature and/or land cards from among them into your hand and the
//   rest on the bottom of your library in a random order.
//   When Torsten dies, create seven 1/1 white Soldier creature tokens.
import { MState, makeState, mtgCard, readyCreature, act, drainStack, MtgCardInstance } from '../../tests/harness.js';

const top7 = () => [
    mtgCard('c1', 'grizzly_bears'),   // creature — takeable
    mtgCard('ld1', 'island'),         // land — takeable
    mtgCard('n1', 'lightning_bolt'),  // instant — NOT takeable
    mtgCard('c2', 'grizzly_bears'),   // creature
    mtgCard('ld2', 'forest'),         // land
    mtgCard('n2', 'shock'),           // instant — NOT takeable
    mtgCard('ld3', 'mountain'),       // land
];
const fallRow = (iid: string, src: string) =>
    ({ instanceId: iid, sourceInstanceId: src, sourceTemplateId: 'torsten_founder_of_benalia', kind: 'trigger' as const, key: 'fall', order: 0 });
const soldiers = (s: MState, pid = 'player_1') =>
    (s.fields.battlefield[pid] || []).filter(c => c.entityId === 'soldier_token');

const castTorsten = (deck: MtgCardInstance[]): MState => {
    let s = makeState({
        floating: { player_1: 'CCCCCGW', player_2: '' },
        hand: { player_1: [mtgCard('tor', 'torsten_founder_of_benalia')], player_2: [] },
        deck: { player_1: deck, player_2: [] },
    });
    s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'tor' }).state;
    // Resolve Torsten + its ETB triggered ability off the stack until the sift
    // choice is pending (bounded, error-checked).
    for (let i = 0; i < 40; i++) {
        const pc = s.fields.pending_choices[0];
        if (pc && pc.entityId === 'torsten_founder_of_benalia_sift') break;
        if (pc && pc.entityId === 'order_triggers') {
            const groups = JSON.parse(pc.counters!.groups as string) as unknown[];
            s = act(s, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { order: groups.map((_, gi) => gi) } }).state;
            continue;
        }
        const r = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!);
        if (r.error) throw new Error(r.error);
        s = r.state;
    }
    return s;
};

describe('Torsten, Founder of Benalia', () => {
    it('ETB: puts the chosen creature/land cards to hand, bottoms the rest', () => {
        let s = castTorsten(top7());
        const sift = s.fields.pending_choices.find(c => c.entityId === 'torsten_founder_of_benalia_sift');
        expect(sift).toBeDefined();
        const done = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { take: ['c1', 'ld1'] } });
        expect(done.error).toBeUndefined();
        s = drainStack(done.state);
        expect(s.fields.hand.player_1!.map(c => c.id).sort()).toEqual(['c1', 'ld1']);
        // The other five revealed cards went to the bottom (still in the deck).
        for (const id of ['n1', 'c2', 'ld2', 'n2', 'ld3']) {
            expect(s.fields.deck.player_1!.some(c => c.id === id)).toBe(true);
        }
        expect(s.fields.deck.player_1!.some(c => c.id === 'c1')).toBe(false);
    });

    it('ETB decline arm: take [] bottoms all seven, hand stays empty', () => {
        let s = castTorsten(top7());
        const done = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { take: [] } });
        expect(done.error).toBeUndefined();
        s = drainStack(done.state);
        expect(s.fields.hand.player_1 ?? []).toHaveLength(0);
        expect(s.fields.deck.player_1!).toHaveLength(7);
    });

    it('ETB validation rejects taking a card that is neither creature nor land', () => {
        const s = castTorsten(top7());
        const bad = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { take: ['c1', 'n1'] } }); // n1 is an instant
        expect(bad.error).toBeTruthy();
    });

    it('ETB with fewer than seven in library reveals only what is there', () => {
        let s = castTorsten([mtgCard('only', 'grizzly_bears'), mtgCard('lonly', 'island')]);
        const done = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { take: ['only'] } });
        expect(done.error).toBeUndefined();
        s = drainStack(done.state);
        expect(s.fields.hand.player_1!.some(c => c.id === 'only')).toBe(true);
    });

    it('dies: creates exactly seven 1/1 Soldier tokens (via a board wipe)', () => {
        let s = makeState({
            floating: { player_1: 'WWCC', player_2: '' },
            hand: { player_1: [mtgCard('wipe', 'day_of_judgment')], player_2: [] },
            battlefield: { player_1: [readyCreature('tor', 'torsten_founder_of_benalia')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), fallRow('fall', 'tor')] } as MState;
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'wipe' });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // wipe resolves → Torsten dies → fall fires
        s = drainStack(s);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'tor')).toBe(false); // Torsten gone
        const sol = soldiers(s);
        expect(sol).toHaveLength(7);
        expect(new Set(sol.map(c => c.id)).size).toBe(7); // all distinct (uniq)
    });
});
