// Per-card oracle test for Moonshadow — co-located with card.ts.
// Oracle:
//   Menace
//   This creature enters with six -1/-1 counters on it.
//   Whenever one or more permanent cards are put into your graveyard from
//     anywhere while this creature has a -1/-1 counter on it, remove a -1/-1
//     counter from this creature.
// NOTE: broad coverage of this card already lives in the central wave file
// tests/wave-10k-graveyard-entry-event-card-put-into-graveyard-moonshadow-worl.test.ts
// (ETB seeding, feed positive/negative, coalesce batch). This co-located file
// keeps a compact oracle check plus the not-covered-there "YOUR graveyard" case.
import { MState, mtgCard, makeState, act, drainStack, calculatePower, calculateToughness, hasKeyword, MtgCardInstance } from '../../tests/harness.js';

// Hand-built permanents skip registerPrintedAbilities, so seed Moonshadow's
// printed "feed" trigger row by hand (the established convention).
const feedRow = (id = 'moon') => ({ instanceId: `feed_${id}`, sourceInstanceId: id, sourceTemplateId: 'moonshadow', kind: 'trigger' as const, key: 'feed', order: 0 });
const withCounters = (c: MtgCardInstance, extra: Record<string, unknown>) =>
    ({ ...c, counters: { tapped: false, summoningSickness: false, damage: 0, ...extra } }) as MtgCardInstance;

describe('Moonshadow', () => {
    it('printed Menace, and enters with six -1/-1 counters — a 1/1 on arrival', () => {
        let s = makeState({ floating: { player_1: 'B', player_2: '' }, hand: { player_1: [mtgCard('moon', 'moonshadow')], player_2: [] } });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'moon' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves → enters, seed fires
        s = drainStack(s);
        const moon = s.fields.battlefield.player_1!.find(c => c.entityId === 'moonshadow')!;
        expect(moon.counters!.plus1).toBe(-6);
        expect(calculatePower(s, moon)).toBe(1);      // 7 − 6
        expect(calculateToughness(s, moon)).toBe(1);
        expect(hasKeyword(s, moon, 'menace')).toBe(true);
    });

    it('feed: a permanent card put into YOUR graveyard removes exactly one -1/-1', () => {
        let s = makeState({ battlefield: { player_1: [
            withCounters(mtgCard('moon', 'moonshadow'), { plus1: -3 }),
            withCounters(mtgCard('bear', 'grizzly_bears'), { damage: 9 }), // lethal → dies this pass
        ], player_2: [] } });
        s = { ...s, effects: [...(s.effects ?? []), feedRow()] } as MState;
        const res = act(s, 'EXCHANGE_PRIORITY', 'player_1'); // death SBA
        expect(res.error).toBeUndefined();
        s = drainStack(res.state); // the feed trigger resolves off the stack
        const moon = s.fields.battlefield.player_1!.find(c => c.entityId === 'moonshadow')!;
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'bear')).toBe(true);
        expect(moon.counters!.plus1).toBe(-2); // one counter removed
    });

    it('BATCHED ("one or more … remove A counter"): two permanent deaths in one sweep remove EXACTLY ONE', () => {
        let s = makeState({ battlefield: { player_1: [
            withCounters(mtgCard('moon', 'moonshadow'), { plus1: -3 }),
            withCounters(mtgCard('c1', 'grizzly_bears'), { damage: 9 }),
            withCounters(mtgCard('c2', 'spectral_sailor'), { damage: 9 }),
        ], player_2: [] } });
        s = { ...s, effects: [...(s.effects ?? []), feedRow()] } as MState;
        const res = act(s, 'EXCHANGE_PRIORITY', 'player_1');
        expect(res.error).toBeUndefined();
        s = res.state;
        expect(s.fields.pending_choices.some(c => c.entityId === 'order_triggers')).toBe(false); // single coalesced firing
        s = drainStack(s);
        const moon = s.fields.battlefield.player_1!.find(c => c.entityId === 'moonshadow')!;
        expect(s.fields.graveyard.player_1!.map(c => c.id).sort()).toEqual(['c1', 'c2']);
        expect(moon.counters!.plus1).toBe(-2); // both deaths are ONE event → one counter
    });

    it('does NOT fire for an OPPONENT\'s permanent going to THEIR graveyard ("your graveyard")', () => {
        let s = makeState({ battlefield: {
            player_1: [withCounters(mtgCard('moon', 'moonshadow'), { plus1: -3 })],
            player_2: [withCounters(mtgCard('foe', 'grizzly_bears'), { damage: 9 })], // opponent's creature dies
        } });
        s = { ...s, effects: [...(s.effects ?? []), feedRow()] } as MState;
        const res = act(s, 'EXCHANGE_PRIORITY', 'player_1');
        expect(res.error).toBeUndefined();
        s = drainStack(res.state);
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'foe')).toBe(true);
        const moon = s.fields.battlefield.player_1!.find(c => c.entityId === 'moonshadow')!;
        expect(moon.counters!.plus1).toBe(-3); // untouched — not YOUR graveyard
    });

    it('does NOT fire once Moonshadow has no -1/-1 counter left (plus1 >= 0)', () => {
        let s = makeState({ battlefield: { player_1: [
            withCounters(mtgCard('moon', 'moonshadow'), { plus1: 0 }), // no -1/-1 left
            withCounters(mtgCard('bear', 'grizzly_bears'), { damage: 9 }),
        ], player_2: [] } });
        s = { ...s, effects: [...(s.effects ?? []), feedRow()] } as MState;
        const res = act(s, 'EXCHANGE_PRIORITY', 'player_1');
        expect(res.error).toBeUndefined();
        s = drainStack(res.state);
        const moon = s.fields.battlefield.player_1!.find(c => c.entityId === 'moonshadow')!;
        expect((moon.counters!.plus1 as number | undefined) ?? 0).toBe(0); // nothing to remove
    });
});
