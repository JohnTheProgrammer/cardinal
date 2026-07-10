// Per-card oracle test for Stormchaser's Talent (a Class enchantment).
// Oracle: ETB create a 1/1 Otter with prowess; {3}{U} Level 2 → return target
// instant/sorcery from your graveyard; {5}{U} Level 3 → whenever you cast an
// instant or sorcery, create an Otter.
import { MState, mtgCard, makeState, act, drainStack, MtgCardInstance } from '../../tests/harness.js';

/** Hand-built effect row (the documented convention for pre-registered rows). */
const trigRow = (key: string, sourceId: string, templateId: string) =>
    ({ instanceId: `${key}_${sourceId}`, sourceInstanceId: sourceId, sourceTemplateId: templateId, kind: 'trigger' as const, key, order: 0 });

const talent = (id: string, level: number): MtgCardInstance =>
    ({ ...mtgCard(id, 'stormchasers_talent'), counters: { level } }) as MtgCardInstance;

describe("Stormchaser's Talent — enroll ETB, leveling, and the level-3 storm", () => {
    it('ETB sets level 1 and creates one Otter token', () => {
        let s = makeState({
            floating: { player_1: 'UU', player_2: '' },
            hand: { player_1: [mtgCard('sct', 'stormchasers_talent')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'sct' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves in
        s = drainStack(s); // enroll trigger resolves off the stack
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'sct')!.counters!.level).toBe(1);
        expect(s.fields.battlefield.player_1!.filter(c => c.entityId === 'otter_token')).toHaveLength(1);
    });

    it('{3}{U} Level 2 returns a target instant/sorcery from the graveyard to hand', () => {
        let s = makeState({
            floating: { player_1: 'UUUU', player_2: '' },
            graveyard: { player_1: [mtgCard('bolt', 'lightning_bolt'), mtgCard('bear', 'grizzly_bears')], player_2: [] },
            battlefield: { player_1: [talent('sct', 1)], player_2: [] },
        });
        const a = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'sct', abilityKey: 'level2' });
        expect(a.error).toBeUndefined();
        s = a.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // ability resolves → level 2 + recall choice
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'sct')!.counters!.level).toBe(2);
        const choice = s.fields.pending_choices[0];
        expect(choice?.entityId).toBe('stormchasers_talent_recall');
        // A creature card in the graveyard is not a legal recall target.
        expect(act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'bear' } }).error).toMatch(/not an instant or sorcery/i);
        const res = act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { card: 'bolt' } });
        expect(res.error).toBeUndefined();
        s = res.state;
        expect(s.fields.hand.player_1!.some(c => c.id === 'bolt')).toBe(true);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'bolt')).toBe(false);
    });

    it('Level 2 with an empty graveyard just levels up (no dangling recall choice)', () => {
        let s = makeState({
            floating: { player_1: 'UUUU', player_2: '' },
            battlefield: { player_1: [talent('sct', 1)], player_2: [] },
        });
        s = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'sct', abilityKey: 'level2' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'sct')!.counters!.level).toBe(2);
        expect(s.fields.pending_choices).toHaveLength(0);
    });

    it('leveling is gated: Level 3 needs Level 2 first, and re-Level-2 is rejected', () => {
        const s2 = makeState({ floating: { player_1: 'UUUUUU', player_2: '' }, battlefield: { player_1: [talent('sct', 1)], player_2: [] } });
        // Can't skip to level 3 from level 1.
        expect(act(s2, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'sct', abilityKey: 'level3' }).error).toMatch(/level 2 first/i);
        // Already level 2 → level2 ability rejected.
        const at2 = makeState({ floating: { player_1: 'UUUUUU', player_2: '' }, battlefield: { player_1: [talent('sct', 2)], player_2: [] } });
        expect(act(at2, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'sct', abilityKey: 'level2' }).error).toMatch(/already level 2/i);
        // {5}{U} Level 3 from level 2 succeeds.
        let s = act(at2, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'sct', abilityKey: 'level3' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'sct')!.counters!.level).toBe(3);
    });

    it('BATCHED: two level-3 Talents both mint an Otter off one instant cast — distinct ids (uniq=index)', () => {
        let s = makeState({
            floating: { player_1: 'RUU', player_2: '' },
            hand: { player_1: [mtgCard('bolt', 'lightning_bolt')], player_2: [] },
            battlefield: { player_1: [talent('sct1', 3), talent('sct2', 3)], player_2: [] },
        });
        // Register both storm_school triggers on the hand-built board.
        s = { ...s, effects: [...(s.effects ?? []), trigRow('storm_school', 'sct1', 'stormchasers_talent'), trigRow('storm_school', 'sct2', 'stormchasers_talent')] } as MState;

        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'bolt', targets: ['player_2'] });
        expect(cast.error).toBeUndefined();
        s = drainStack(cast.state); // both storm_school firings + the bolt resolve
        const otters = s.fields.battlefield.player_1!.filter(c => c.entityId === 'otter_token');
        expect(otters).toHaveLength(2); // one per Talent
        expect(new Set(otters.map(c => c.id)).size).toBe(2); // no colliding token id in one settle batch
    });

    it('storm_school stays silent below level 3 and for non-instant/sorcery casts', () => {
        // Level 2 Talent: no otter on an instant cast.
        let s = makeState({
            floating: { player_1: 'R', player_2: '' },
            hand: { player_1: [mtgCard('bolt', 'lightning_bolt')], player_2: [] },
            battlefield: { player_1: [talent('sct', 2)], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), trigRow('storm_school', 'sct', 'stormchasers_talent')] } as MState;
        s = drainStack(act(s, 'CAST_SPELL', 'player_1', { cardId: 'bolt', targets: ['player_2'] }).state);
        expect(s.fields.battlefield.player_1!.filter(c => c.entityId === 'otter_token')).toHaveLength(0);

        // Level 3 Talent but a CREATURE cast → still no otter.
        let t = makeState({
            floating: { player_1: 'GG', player_2: '' },
            hand: { player_1: [mtgCard('bear', 'grizzly_bears')], player_2: [] },
            battlefield: { player_1: [talent('sct', 3)], player_2: [] },
        });
        t = { ...t, effects: [...(t.effects ?? []), trigRow('storm_school', 'sct', 'stormchasers_talent')] } as MState;
        t = drainStack(act(t, 'CAST_SPELL', 'player_1', { cardId: 'bear' }).state);
        expect(t.fields.battlefield.player_1!.filter(c => c.entityId === 'otter_token')).toHaveLength(0);
    });
});
