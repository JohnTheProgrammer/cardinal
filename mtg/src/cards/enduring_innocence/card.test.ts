// Per-card oracle test for Enduring Innocence — the once-per-turn "small
// creature entered → draw" trigger and the dies→return-as-enchantment trigger.
import { MState, mtgCard, makeState, readyCreature, act, drainStack, isCreatureNow, MtgCardInstance } from '../../tests/harness.js';

const resolve = (s: MState) => act(act(s, 'EXCHANGE_PRIORITY', 'player_1').state, 'EXCHANGE_PRIORITY', 'player_2').state;
type Eff = NonNullable<MState['effects']>[number];
const trigRow = (iid: string, src: string, key: string): Eff =>
    ({ instanceId: iid, sourceInstanceId: src, sourceTemplateId: 'enduring_innocence', key, kind: 'trigger', order: 0 });
const ei = (id: string, counters: Record<string, unknown> = {}) =>
    ({ ...readyCreature(id, 'enduring_innocence'), counters: { tapped: false, summoningSickness: false, damage: 0, ...counters } } as MtgCardInstance);

describe('Enduring Innocence — flock draw', () => {
    it('a small creature (power ≤2) entering draws a card, and sets the once-per-turn latch', () => {
        let s = makeState({
            floating: { player_1: 'GG', player_2: '' },
            hand: { player_1: [mtgCard('elf', 'llanowar_elves')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island')], player_2: [] },
            battlefield: { player_1: [ei('inn')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), trigRow('flock_inn', 'inn', 'flock')] };
        s = drainStack(resolve(act(s, 'CAST_SPELL', 'player_1', { cardId: 'elf' }).state));
        expect(s.counters.cards_drawn_this_turn.player_1).toBe(1);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'inn')!.counters!.activations_flock).toBe(1);
    });

    it('a SECOND small creature the same turn draws nothing (triggers only once each turn)', () => {
        // Start already latched (activations_flock = 1).
        let s = makeState({
            floating: { player_1: 'GG', player_2: '' },
            hand: { player_1: [mtgCard('elf', 'llanowar_elves')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island')], player_2: [] },
            battlefield: { player_1: [ei('inn', { activations_flock: 1 })], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), trigRow('flock_inn', 'inn', 'flock')] };
        s = drainStack(resolve(act(s, 'CAST_SPELL', 'player_1', { cardId: 'elf' }).state));
        expect(s.counters.cards_drawn_this_turn.player_1).toBe(0);
    });

    it('a power-3 creature entering does NOT draw (power must be 2 or less)', () => {
        let s = makeState({
            floating: { player_1: 'RRR', player_2: '' },
            hand: { player_1: [mtgCard('big', 'screaming_nemesis')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
            battlefield: { player_1: [ei('inn')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), trigRow('flock_inn', 'inn', 'flock')] };
        s = drainStack(resolve(act(s, 'CAST_SPELL', 'player_1', { cardId: 'big' }).state));
        expect(s.counters.cards_drawn_this_turn.player_1).toBe(0);
    });

    it('BATCHED: two small tokens entering in one batch (Esika ETB) still draw only ONCE', () => {
        let s = makeState({
            floating: { player_1: 'GGGG', player_2: '' },
            hand: { player_1: [mtgCard('chariot', 'esikas_chariot')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island'), mtgCard('d3', 'island')], player_2: [] },
            battlefield: { player_1: [ei('inn')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), trigRow('flock_inn', 'inn', 'flock')] };
        s = drainStack(resolve(act(s, 'CAST_SPELL', 'player_1', { cardId: 'chariot' }).state));
        expect(s.fields.battlefield.player_1!.filter(c => c.entityId === 'cat_token')).toHaveLength(2);
        // "Whenever one or more other creatures ... enter, draw a card. This
        // ability triggers only once each turn." Two 2/2 Cats entering in ONE
        // batch is a single "one or more ... enter" event → draw exactly ONE.
        // The flock trigger uses coalesceBatch (CR 603.2a) so one batch of
        // simultaneous entries collapses to a single firing.
        expect(s.counters.cards_drawn_this_turn.player_1).toBe(1);
    });
});

describe('Enduring Innocence — dies then returns as an enchantment', () => {
    it('when it dies as a creature it returns to the battlefield as a non-creature enchantment', () => {
        let s = makeState({
            floating: { player_1: 'WWWR', player_2: '' },
            hand: { player_1: [mtgCard('inn', 'enduring_innocence'), mtgCard('sh', 'shock')], player_2: [] },
        });
        s = drainStack(resolve(act(s, 'CAST_SPELL', 'player_1', { cardId: 'inn' }).state)); // real entry registers endure
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'inn')).toBe(true);
        // Shock its own Innocence (2 damage vs toughness 1) → it dies, then returns.
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'sh', targets: ['inn'] });
        expect(cast.error).toBeUndefined();
        s = drainStack(resolve(cast.state));
        const back = s.fields.battlefield.player_1!.find(c => c.id === 'inn')!;
        expect(back).toBeDefined();                        // returned to the battlefield
        expect(back.counters!.enduringSpent).toBe(true);
        expect(isCreatureNow(s, back)).toBe(false);        // it's an enchantment, not a creature
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'inn')).toBe(false); // it did not stay dead (Shock itself is in the yard)
    });

    it('BATCHED: two Innocences dying to one lethal-damage sweep both return as enchantments', () => {
        let s = makeState({
            battlefield: { player_1: [ei('a', { damage: 1 }), ei('b', { damage: 1 })], player_2: [] },
        });
        // Both carry a live endure row and already have lethal damage marked;
        // the next settle's SBA kills both in one batch → both endure fire.
        s = { ...s, effects: [...(s.effects ?? []), trigRow('endure_a', 'a', 'endure'), trigRow('endure_b', 'b', 'endure')] };
        s = drainStack(act(s, 'EXCHANGE_PRIORITY', 'player_1').state);
        const back = s.fields.battlefield.player_1!;
        expect(back.find(c => c.id === 'a')?.counters!.enduringSpent).toBe(true);
        expect(back.find(c => c.id === 'b')?.counters!.enduringSpent).toBe(true);
        expect(back.filter(c => c.id === 'a' || c.id === 'b')).toHaveLength(2);
        expect(s.fields.graveyard.player_1 ?? []).toHaveLength(0);
    });

    it('once only: an already-spent Innocence dying does NOT return again', () => {
        let s = makeState({
            battlefield: { player_1: [ei('inn', { damage: 1, enduringSpent: true })], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), trigRow('endure_inn', 'inn', 'endure')] };
        s = drainStack(act(s, 'EXCHANGE_PRIORITY', 'player_1').state);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'inn')).toBe(false); // stayed dead
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'inn')).toBe(true);
    });
});
