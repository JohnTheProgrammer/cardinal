// Per-card oracle test for Saheeli, Sublime Artificer.
//  Static: Whenever you cast a NONCREATURE spell, create a 1/1 Servo.
//  −2: Target artifact you control becomes a copy of another artifact/creature
//      you control until end of turn (and is an artifact in addition).
import { MState, mtgCard, makeState, act, drainStack, currentTypes, MtgCardInstance } from '../../tests/harness.js';

const walker = (id: string, loyalty = 5) =>
    ({ ...mtgCard(id, 'saheeli_sublime_artificer'), counters: { loyalty, activations_loyalty: 0 } }) as MtgCardInstance;
const ready = (id: string, entityId: string) =>
    ({ ...mtgCard(id, entityId), counters: { tapped: false, summoningSickness: false, damage: 0 } }) as MtgCardInstance;
const artistryRow = (id: string) =>
    ({ instanceId: `artistry_${id}`, sourceInstanceId: id, sourceTemplateId: 'saheeli_sublime_artificer', kind: 'trigger' as const, key: 'artistry', order: 0 });

describe('Saheeli, Sublime Artificer', () => {
    it('casting a NONCREATURE spell mints exactly one Servo', () => {
        let s = makeState({
            floating: { player_1: 'R', player_2: '' },
            hand: { player_1: [mtgCard('shk', 'shock')], player_2: [] },
            battlefield: { player_1: [walker('saheeli')], player_2: [ready('dummy', 'grizzly_bears')] },
        });
        s = { ...s, effects: [...(s.effects ?? []), artistryRow('saheeli')] } as MState;
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'shk', targets: ['dummy'] });
        expect(cast.error).toBeUndefined();
        s = drainStack(cast.state);
        expect(s.fields.battlefield.player_1!.filter(c => c.entityId === 'servo_token')).toHaveLength(1);
    });

    it('casting a CREATURE spell mints no Servo', () => {
        let s = makeState({
            floating: { player_1: 'CG', player_2: '' },
            hand: { player_1: [mtgCard('bear', 'grizzly_bears')], player_2: [] },
            battlefield: { player_1: [walker('saheeli')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), artistryRow('saheeli')] } as MState;
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'bear' });
        expect(cast.error).toBeUndefined();
        s = drainStack(cast.state);
        expect(s.fields.battlefield.player_1!.some(c => c.entityId === 'servo_token')).toBe(false);
    });

    it("an opponent's noncreature spell does not trigger artistry", () => {
        let s = makeState({
            floating: { player_1: '', player_2: 'R' },
            hand: { player_1: [], player_2: [mtgCard('shk', 'shock')] },
            battlefield: { player_1: [walker('saheeli'), ready('dummy', 'grizzly_bears')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), artistryRow('saheeli')] } as MState;
        // Pass priority to p2 so they may cast at instant speed.
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        const cast = act(s, 'CAST_SPELL', 'player_2', { cardId: 'shk', targets: ['dummy'] });
        expect(cast.error).toBeUndefined();
        s = drainStack(cast.state);
        expect(s.fields.battlefield.player_1!.some(c => c.entityId === 'servo_token')).toBe(false);
    });

    // The counter/mint path fires once PER cast: two noncreature spells this turn
    // yield two Servos (no double-mint on either, no drop).
    it('two noncreature spells in a turn make two Servos (one per cast)', () => {
        let s = makeState({
            floating: { player_1: 'RR', player_2: '' },
            hand: { player_1: [mtgCard('s1', 'shock'), mtgCard('s2', 'shock')], player_2: [] },
            battlefield: { player_1: [walker('saheeli')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), artistryRow('saheeli')] } as MState;
        const c1 = act(s, 'CAST_SPELL', 'player_1', { cardId: 's1', targets: ['player_2'] });
        expect(c1.error).toBeUndefined();
        s = drainStack(c1.state);
        expect(s.fields.battlefield.player_1!.filter(c => c.entityId === 'servo_token')).toHaveLength(1);
        const c2 = act(s, 'CAST_SPELL', 'player_1', { cardId: 's2', targets: ['player_2'] });
        expect(c2.error).toBeUndefined();
        s = drainStack(c2.state);
        expect(s.fields.battlefield.player_1!.filter(c => c.entityId === 'servo_token')).toHaveLength(2);
    });

    it('−2 mirror_gift: an artifact becomes a copy of a creature you control (still an artifact); loyalty drops 5→3', () => {
        let s = makeState({
            battlefield: { player_1: [walker('saheeli', 5), ready('bomb', 'aether_spellbomb'), ready('bear', 'grizzly_bears')], player_2: [] },
        });
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'saheeli', abilityKey: 'mirror_gift', targets: ['bomb', 'bear'] });
        expect(r.error).toBeUndefined();
        s = drainStack(r.state);
        const bomb = s.fields.battlefield.player_1!.find(c => c.id === 'bomb')!;
        const types = currentTypes(s, bomb);
        expect(types).toContain('creature'); // copied the Bear
        expect(types).toContain('artifact'); // "an artifact in addition to its other types"
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'saheeli')!.counters!.loyalty).toBe(3);
    });

    it('mirror_gift validateTargets: needs two distinct targets, both yours, first an artifact', () => {
        const s = makeState({
            battlefield: { player_1: [walker('saheeli', 5), ready('bomb', 'aether_spellbomb'), ready('bear', 'grizzly_bears')],
                           player_2: [ready('theirs', 'aether_spellbomb')] },
        });
        // Only one target.
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'saheeli', abilityKey: 'mirror_gift', targets: ['bomb'] }).error).toBeDefined();
        // Same target twice.
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'saheeli', abilityKey: 'mirror_gift', targets: ['bomb', 'bomb'] }).error).toBeDefined();
        // First target not an artifact (a creature).
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'saheeli', abilityKey: 'mirror_gift', targets: ['bear', 'bomb'] }).error).toBeDefined();
        // Second target an opponent's permanent.
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'saheeli', abilityKey: 'mirror_gift', targets: ['bomb', 'theirs'] }).error).toBeDefined();
    });
});
