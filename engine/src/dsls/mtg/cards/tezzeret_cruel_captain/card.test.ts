// Per-card oracle test for Tezzeret, Cruel Captain — a passive artifact-ETB
// loyalty trigger, the 0 untap (+ counter on an artifact creature), the −3
// artifact tutor, and the −7 Robot emblem.
import { MState, mtgCard, makeState, act, drainStack, MtgCardInstance } from '../../tests/harness.js';

const walker = (id: string, entityId: string, loyalty: number) =>
    ({ ...mtgCard(id, entityId), counters: { loyalty, activations_loyalty: 0 } }) as MtgCardInstance;
const onField = (id: string, entityId: string, counters: Record<string, unknown>) =>
    ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;
const trigRow = (iid: string, src: string, tpl: string, key: string) =>
    ({ instanceId: iid, sourceInstanceId: src, sourceTemplateId: tpl, key, kind: 'trigger', order: 0 });
const loyalty = (s: MState) => s.fields.battlefield.player_1!.find(c => c.id === 'tezz')!.counters!.loyalty;
const resolve = (s: MState) => {
    s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
    return act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
};

describe('Tezzeret, Cruel Captain — loyalty machinery', () => {
    it('accrue: each of YOUR artifacts entering adds a loyalty counter; a nonartifact adds none', () => {
        let s = makeState({
            floating: { player_1: 'GG', player_2: '' },
            hand: { player_1: [mtgCard('mox', 'mox_jet'), mtgCard('petal', 'lotus_petal'), mtgCard('bear', 'grizzly_bears')], player_2: [] },
            deck: { player_1: [mtgCard('pd', 'island')], player_2: [] },
            battlefield: { player_1: [walker('tezz', 'tezzeret_cruel_captain', 4)], player_2: [] },
        });
        s = { ...s, effects: [trigRow('accrue_t', 'tezz', 'tezzeret_cruel_captain', 'accrue')] } as MState;

        s = drainStack(act(s, 'CAST_SPELL', 'player_1', { cardId: 'mox' }).state);
        expect(loyalty(s)).toBe(5); // artifact #1 → +1

        s = drainStack(act(s, 'CAST_SPELL', 'player_1', { cardId: 'petal' }).state);
        expect(loyalty(s)).toBe(6); // artifact #2 → +1 (relative add, collision-safe)

        s = drainStack(act(s, 'CAST_SPELL', 'player_1', { cardId: 'bear' }).state); // Grizzly Bears — not an artifact
        expect(loyalty(s)).toBe(6); // wrong-class guard: no loyalty
    });

    it('0: untaps an artifact creature AND grows it; a nonartifact creature is only untapped', () => {
        // Artifact creature branch.
        let s = makeState({
            battlefield: { player_1: [walker('tezz', 'tezzeret_cruel_captain', 4),
                                      onField('strix', 'baleful_strix', { tapped: true, summoningSickness: false, damage: 0 })], player_2: [] },
        });
        const a = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'tezz', abilityKey: 'jolt', targets: ['strix'] });
        expect(a.error).toBeUndefined();
        s = resolve(a.state);
        const strix = s.fields.battlefield.player_1!.find(c => c.id === 'strix')!;
        expect(strix.counters!.tapped).toBe(false);
        expect(strix.counters!.plus1).toBe(1); // artifact creature → +1/+1
        expect(loyalty(s)).toBe(4);            // 0 ability costs no loyalty

        // Nonartifact creature branch (fresh state — one loyalty ability/turn).
        let s2 = makeState({
            battlefield: { player_1: [walker('tezz', 'tezzeret_cruel_captain', 4),
                                      onField('bear', 'grizzly_bears', { tapped: true, summoningSickness: false, damage: 0 })], player_2: [] },
        });
        s2 = resolve(act(s2, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'tezz', abilityKey: 'jolt', targets: ['bear'] }).state);
        const bear = s2.fields.battlefield.player_1!.find(c => c.id === 'bear')!;
        expect(bear.counters!.tapped).toBe(false);
        expect(bear.counters!.plus1).toBeUndefined(); // untap only, no counter
    });

    it('−3 tutors an artifact with mana value 1 or less into hand', () => {
        let s = makeState({
            deck: { player_1: [mtgCard('mox', 'mox_jet'), mtgCard('bear', 'grizzly_bears'), mtgCard('sol', 'sol_ring')], player_2: [] },
            battlefield: { player_1: [walker('tezz', 'tezzeret_cruel_captain', 4)], player_2: [] },
        });
        const a = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'tezz', abilityKey: 'salvage' });
        expect(a.error).toBeUndefined();
        s = a.state;
        expect(loyalty(s)).toBe(1); // 4 − 3
        s = drainStack(s, (st, pc) => pc.entityId === 'tezzeret_cruel_captain_search'
            ? act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: 'mox' } }).state : null);
        expect(s.fields.hand.player_1!.map(c => c.id)).toContain('mox');
        expect(s.fields.deck.player_1!.some(c => c.id === 'mox')).toBe(false);
    });

    it('−3 rejects a non-matching pick (mana value above 1)', () => {
        let s = makeState({
            deck: { player_1: [mtgCard('sol', 'sol_ring'), mtgCard('bear', 'grizzly_bears')], player_2: [] },
            battlefield: { player_1: [walker('tezz', 'tezzeret_cruel_captain', 4)], player_2: [] },
        });
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'tezz', abilityKey: 'salvage' }).state;
        s = drainStack(s, (st, pc) => {
            if (pc.entityId !== 'tezzeret_cruel_captain_search') return null;
            // Sol Ring is mana value 1 → allowed; Grizzly Bears isn't an artifact.
            expect(act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: 'bear' } }).error).toBeDefined();
            return act(st, 'SUBMIT_CHOICE', 'player_1', { answer: { cardId: 'sol' } }).state;
        });
        expect(s.fields.hand.player_1!.map(c => c.id)).toContain('sol');
    });

    it('−7 mints the Robot emblem into the command zone', () => {
        let s = makeState({
            battlefield: { player_1: [walker('tezz', 'tezzeret_cruel_captain', 7)], player_2: [] },
        });
        const a = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'tezz', abilityKey: 'dominion' });
        expect(a.error).toBeUndefined();
        s = resolve(a.state);
        expect(s.fields.command.player_1!.some(c => c.entityId === 'tezzeret_emblem')).toBe(true);
    });

    it('honors the one-loyalty-ability-per-turn latch', () => {
        let s = makeState({
            battlefield: { player_1: [walker('tezz', 'tezzeret_cruel_captain', 4),
                                      onField('strix', 'baleful_strix', { tapped: true, summoningSickness: false, damage: 0 })], player_2: [] },
        });
        s = resolve(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'tezz', abilityKey: 'jolt', targets: ['strix'] }).state);
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'tezz', abilityKey: 'jolt', targets: ['strix'] }).error)
            .toMatch(/already activated a loyalty ability/i);
    });
});
