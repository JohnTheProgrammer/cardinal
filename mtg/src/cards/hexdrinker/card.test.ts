// Per-card oracle test for Hexdrinker. Level up {1} (sorcery speed) drives a
// `level` counter; the 7b P/T modifier bands 0-2:2/1, 3-7:4/4, 8+:6/6, and
// crossing 3 / 8 registers protection-from-instants / protection-from-everything.
import { MState, mtgCard, makeState, act, calculatePower, calculateToughness, MtgCardInstance } from '../../tests/harness.js';

const withCounters = (c: MtgCardInstance, extra: Record<string, unknown>): MtgCardInstance =>
    ({ ...c, counters: { tapped: false, summoningSickness: false, damage: 0, ...extra } }) as MtgCardInstance;

// A seeded hex_pt modifier row for a given hexdrinker instance — a hand-built
// board never runs registerPrintedAbilities, so the static P/T modifier must be
// planted for calculatePower to band it.
const hexPt = (id: string) =>
    ({ instanceId: `hp_${id}`, sourceInstanceId: id, sourceTemplateId: 'hexdrinker', kind: 'modifier' as const, key: 'hex_pt', order: 0, targetId: id });

const resolveStack = (s: MState): MState => {
    for (let i = 0; i < 30 && s.fields.stack.length > 0; i++) {
        const r = act(s, 'EXCHANGE_PRIORITY', s.counters.priority!);
        if (r.error) throw new Error(r.error);
        s = r.state;
    }
    return s;
};
const hex = (s: MState, id: string) => s.fields.battlefield.player_1!.find(c => c.id === id)!;

describe('Hexdrinker — level up {1} and the protection tiers', () => {
    it('level up adds a level counter; below level 3 it stays a 2/1 with no protection', () => {
        let s = makeState({ floating: { player_1: 'C', player_2: '' },
            battlefield: { player_1: [withCounters(mtgCard('h', 'hexdrinker'), { level: 1 })], player_2: [] } });
        s = { ...s, effects: [...(s.effects ?? []), hexPt('h')] } as MState;
        s = resolveStack(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'h', abilityKey: 'level_up', targets: [], payment: {} }).state);
        expect(hex(s, 'h').counters!.level).toBe(2);
        expect(calculatePower(s, hex(s, 'h'))).toBe(2);
        expect(calculateToughness(s, hex(s, 'h'))).toBe(1);
        expect((s.effects ?? []).some(e => e.key === 'protection_from_type' || e.key === 'protection_everything')).toBe(false);
    });

    it('crossing to level 3 becomes a 4/4 with protection from instants (an instant can no longer target it)', () => {
        let s = makeState({ floating: { player_1: 'C', player_2: 'R' },
            hand: { player_1: [], player_2: [mtgCard('bolt', 'lightning_bolt')] },
            battlefield: { player_1: [withCounters(mtgCard('h', 'hexdrinker'), { level: 2 })], player_2: [] } });
        s = { ...s, effects: [...(s.effects ?? []), hexPt('h')] } as MState;
        s = resolveStack(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'h', abilityKey: 'level_up', targets: [], payment: {} }).state);
        expect(hex(s, 'h').counters!.level).toBe(3);
        expect(calculatePower(s, hex(s, 'h'))).toBe(4);
        expect(calculateToughness(s, hex(s, 'h'))).toBe(4);
        expect((s.effects ?? []).filter(e => e.key === 'protection_from_type' && e.targetId === 'h')).toHaveLength(1);
        const p2 = { ...s, counters: { ...s.counters, priority: 'player_2' } } as MState;
        expect(act(p2, 'CAST_SPELL', 'player_2', { cardId: 'bolt', targets: ['h'] }).error).toContain('protection');
    });

    it('crossing to level 8 becomes a 6/6 with protection from everything', () => {
        let s = makeState({ floating: { player_1: 'C', player_2: 'R' },
            hand: { player_1: [], player_2: [mtgCard('bolt', 'lightning_bolt')] },
            battlefield: { player_1: [withCounters(mtgCard('h', 'hexdrinker'), { level: 7 })], player_2: [] } });
        s = { ...s, effects: [...(s.effects ?? []), hexPt('h')] } as MState;
        s = resolveStack(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'h', abilityKey: 'level_up', targets: [], payment: {} }).state);
        expect(hex(s, 'h').counters!.level).toBe(8);
        expect(calculatePower(s, hex(s, 'h'))).toBe(6);
        expect(calculateToughness(s, hex(s, 'h'))).toBe(6);
        expect((s.effects ?? []).filter(e => e.key === 'protection_everything' && e.targetId === 'h')).toHaveLength(1);
        const p2 = { ...s, counters: { ...s.counters, priority: 'player_2' } } as MState;
        expect(act(p2, 'CAST_SPELL', 'player_2', { cardId: 'bolt', targets: ['h'] }).error).toContain('protection');
    });

    it('level up is sorcery speed only — blocked over a non-empty stack and on an opponent\'s turn', () => {
        const overStack = makeState({ floating: { player_1: 'C', player_2: '' },
            battlefield: { player_1: [withCounters(mtgCard('h', 'hexdrinker'), { level: 0 })], player_2: [] },
            stack: [mtgCard('dummy', 'shock')] });
        expect(act(overStack, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'h', abilityKey: 'level_up', targets: [], payment: {} }).error).toBeTruthy();

        const offTurn = makeState({ activePlayerId: 'player_2', priority: 'player_1', floating: { player_1: 'C', player_2: '' },
            battlefield: { player_1: [withCounters(mtgCard('h', 'hexdrinker'), { level: 0 })], player_2: [] } });
        expect(act(offTurn, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'h', abilityKey: 'level_up', targets: [], payment: {} }).error).toBeTruthy();
    });

    it('BATCHED: two Hexdrinkers each cross to level 3 → two distinct protection rows, no ADD_EFFECT collision', () => {
        let s = makeState({ floating: { player_1: 'CC', player_2: '' },
            battlefield: { player_1: [
                withCounters(mtgCard('h1', 'hexdrinker'), { level: 2 }),
                withCounters(mtgCard('h2', 'hexdrinker'), { level: 2 }),
            ], player_2: [] } });
        s = { ...s, effects: [...(s.effects ?? []), hexPt('h1'), hexPt('h2')] } as MState;
        const r1 = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'h1', abilityKey: 'level_up', targets: [], payment: {} });
        expect(r1.error).toBeUndefined();
        s = resolveStack(r1.state);
        const r2 = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'h2', abilityKey: 'level_up', targets: [], payment: {} });
        expect(r2.error).toBeUndefined(); // per-source instanceId ⇒ no collision with h1's row
        s = resolveStack(r2.state);
        const rows = (s.effects ?? []).filter(e => e.key === 'protection_from_type');
        expect(rows.map(e => e.instanceId).sort()).toEqual(['hex_prot_instant_h1', 'hex_prot_instant_h2']);
        expect(calculatePower(s, hex(s, 'h1'))).toBe(4);
        expect(calculatePower(s, hex(s, 'h2'))).toBe(4);
    });
});
