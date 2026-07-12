// Per-card oracle test, co-located with the card def. Shared driver helpers
// come from the MTG test harness barrel.
//   Oath of Druids — {1}{G} Enchantment. At the beginning of EACH player's
//   upkeep, that player, IF an opponent controls more creatures, MAY reveal
//   from the top of their library until a creature card, put it onto the
//   battlefield, and bin all other cards revealed this way. Symmetric.
import { MState, mtgCard, makeState, readyCreature, act, passUntil, drainStack, MtgCardInstance } from '../../tests/harness.js';

// The upkeep trigger is a printed ability; a real entry registers it — a
// hand-built board must inject its row (source = the on-battlefield Oath).
const oathRow = (iid: string, src: string) =>
    ({ instanceId: iid, sourceInstanceId: src, sourceTemplateId: 'oath_of_druids', key: 'oath', kind: 'trigger' as const, order: 0 });
const enchant = (id: string) => ({ ...mtgCard(id, 'oath_of_druids') }) as MtgCardInstance;

// Resolve the fired oath trigger(s) off the stack, answering each posted oath
// choice with `reveal`, counting how many were posed. Bounded via drainStack.
function driveOath(s: MState, reveal: boolean, seen?: { n: number }): MState {
    return drainStack(s, (st, pc) => {
        if (pc.entityId !== 'oath_of_druids_oath') return null;
        if (seen) seen.n++;
        return act(st, 'SUBMIT_CHOICE', pc.counters!.chooser as string, { answer: { reveal } }).state;
    });
}

describe('Oath of Druids — symmetric upkeep catch-up', () => {
    it("the upkeep player, when behind on creatures, reveals until a creature and puts it onto the battlefield (rest binned)", () => {
        // p1 controls Oath and 0 creatures; p2 has 2 → on p1's upkeep p1 is behind.
        let s = makeState({
            deck: { player_1: [mtgCard('land', 'island'), mtgCard('cr', 'grizzly_bears'), mtgCard('deep', 'forest')], player_2: [mtgCard('q', 'mountain')] },
            battlefield: {
                player_1: [enchant('oath')],
                player_2: [readyCreature('a', 'grizzly_bears'), readyCreature('b', 'grizzly_bears')],
            },
        });
        s = { ...s, effects: [oathRow('o1', 'oath')] } as MState;
        // p2's upkeep first: p2 is AHEAD, so no trigger there (clean pass-through).
        s = passUntil(s, 'upkeep', 'player_2');
        s = passUntil(s, 'upkeep', 'player_1'); // p1's own upkeep → behind → trigger fires
        s = driveOath(s, true);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'cr')).toBe(true);   // creature put in
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'land')).toBe(true);   // the land revealed before it is binned
        expect(s.fields.deck.player_1!.some(c => c.id === 'deep')).toBe(true);        // untouched below the creature
    });

    it('SYMMETRIC: on the OPPONENT\'s upkeep, the opponent (behind) is the one who reveals', () => {
        // p1 controls Oath and 2 creatures; p2 has 0 → on p2's upkeep p2 is behind.
        let s = makeState({
            deck: { player_1: [mtgCard('x', 'island')], player_2: [mtgCard('land', 'mountain'), mtgCard('cr', 'grizzly_bears')] },
            battlefield: {
                player_1: [enchant('oath'), readyCreature('a', 'grizzly_bears'), readyCreature('b', 'grizzly_bears')],
                player_2: [],
            },
        });
        s = { ...s, effects: [oathRow('o1', 'oath')] } as MState;
        s = passUntil(s, 'upkeep', 'player_2');
        // The posted choice belongs to p2 even though p1 controls Oath.
        s = drainStack(s, (st, pc) => {
            if (pc.entityId !== 'oath_of_druids_oath') return null;
            expect(pc.counters!.chooser).toBe('player_2');
            return act(st, 'SUBMIT_CHOICE', 'player_2', { answer: { reveal: true } }).state;
        });
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'cr')).toBe(true);
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'land')).toBe(true);
    });

    it('no trigger when the upkeep player is NOT behind on creatures', () => {
        // p2 has more creatures than p1; on p2's upkeep p2 is not behind → nothing.
        let s = makeState({
            deck: { player_1: [mtgCard('x', 'island')], player_2: [mtgCard('cr', 'grizzly_bears')] },
            battlefield: {
                player_1: [enchant('oath'), readyCreature('a', 'grizzly_bears')],
                player_2: [readyCreature('b', 'grizzly_bears'), readyCreature('c', 'grizzly_bears')],
            },
        });
        s = { ...s, effects: [oathRow('o1', 'oath')] } as MState;
        s = passUntil(s, 'upkeep', 'player_2');
        expect(s.fields.pending_choices).toHaveLength(0);
        expect(s.fields.stack).toHaveLength(0);
        expect(s.fields.deck.player_2!.some(c => c.id === 'cr')).toBe(true); // untouched
    });

    it('decline arm: choosing NOT to reveal leaves the library intact', () => {
        let s = makeState({
            deck: { player_1: [mtgCard('land', 'island'), mtgCard('cr', 'grizzly_bears')], player_2: [mtgCard('q1', 'mountain'), mtgCard('q2', 'mountain')] },
            battlefield: {
                player_1: [enchant('oath')],
                player_2: [readyCreature('a', 'grizzly_bears')],
            },
        });
        s = { ...s, effects: [oathRow('o1', 'oath')] } as MState;
        s = passUntil(s, 'upkeep', 'player_2');
        s = passUntil(s, 'upkeep', 'player_1');
        s = driveOath(s, false);
        expect(s.fields.deck.player_1!.map(c => c.id)).toEqual(['land', 'cr']); // nothing revealed/moved
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'cr')).toBe(false);
    });

    it('reveal with no creature in the library moves nothing (totality)', () => {
        let s = makeState({
            deck: { player_1: [mtgCard('l1', 'island'), mtgCard('l2', 'forest')], player_2: [mtgCard('q1', 'mountain'), mtgCard('q2', 'mountain')] }, // p1 all lands
            battlefield: {
                player_1: [enchant('oath')],
                player_2: [readyCreature('a', 'grizzly_bears')],
            },
        });
        s = { ...s, effects: [oathRow('o1', 'oath')] } as MState;
        s = passUntil(s, 'upkeep', 'player_2');
        s = passUntil(s, 'upkeep', 'player_1');
        s = driveOath(s, true);
        // No creature found → "if you do" fails; the whole library stays put.
        expect(s.fields.deck.player_1!.map(c => c.id)).toEqual(['l1', 'l2']);
        expect(s.fields.graveyard.player_1 ?? []).toHaveLength(0);
    });

    it('BATCHED: two Oaths fire on one upkeep — each poses its own choice, no id collision', () => {
        // Two Oaths on p1's battlefield; p1 behind (p2 has 3). Both watch the same
        // UPKEEP_BEGAN and gather in ONE batch — the uniq folds the firing index,
        // so both choices post (and resolve) without an ADD_EFFECT collision.
        let s = makeState({
            deck: { player_1: [mtgCard('la', 'island'), mtgCard('ca', 'grizzly_bears'), mtgCard('lb', 'forest'), mtgCard('cb', 'grizzly_bears')], player_2: [mtgCard('q1', 'mountain'), mtgCard('q2', 'mountain')] },
            battlefield: {
                player_1: [enchant('oath1'), enchant('oath2')],
                player_2: [readyCreature('a', 'grizzly_bears'), readyCreature('b', 'grizzly_bears'), readyCreature('c', 'grizzly_bears')],
            },
        });
        s = { ...s, effects: [oathRow('o1', 'oath1'), oathRow('o2', 'oath2')] } as MState;
        s = passUntil(s, 'upkeep', 'player_2');
        s = passUntil(s, 'upkeep', 'player_1');
        const seen = { n: 0 };
        s = driveOath(s, true, seen);
        expect(seen.n).toBe(2); // both Oaths posed a choice
        // Both reveals landed a creature — p1 ends with two new creatures.
        expect(s.fields.battlefield.player_1!.filter(c => c.id === 'ca' || c.id === 'cb')).toHaveLength(2);
    });
});
