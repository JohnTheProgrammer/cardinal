// Per-card oracle test for Fiery Confluence. Shared driver + toolkit come from
// the MTG test harness barrel (see src/dsls/mtg/tests/harness.ts).
import { MState, mtgCard, makeState, readyCreature, act, MtgCardInstance } from '../../tests/harness.js';

// {2}{R}{R} Sorcery — "Choose three. You may choose the same mode more than
// once. • 1 damage to each creature. • 2 damage to each opponent. • Destroy
// target artifact." Damage picks aggregate per victim (one DAMAGE_TARGET each).
const rock = (id: string) => ({ ...mtgCard(id, 'sol_ring'), counters: { tapped: false } }) as MtgCardInstance;
const resolve = (s: MState): MState => {
    let t = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
    t = act(t, 'EXCHANGE_PRIORITY', 'player_2').state; // Confluence resolves + SBA
    return t;
};

describe('Fiery Confluence — choose three (repeatable) modal sorcery', () => {
    it('burn-creatures chosen three times deals 3 to EACH creature (aggregated, not three siblings)', () => {
        let s = makeState({
            floating: { player_1: 'RRRR', player_2: '' },
            hand: { player_1: [mtgCard('fc', 'fiery_confluence')], player_2: [] },
            battlefield: { player_1: [readyCreature('bear', 'grizzly_bears')], player_2: [readyCreature('wurm', 'worldspine_wurm')] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'fc', modes: ['burn_creatures', 'burn_creatures', 'burn_creatures'], modeTargets: [null, null, null], targets: [] });
        expect(cast.error).toBeUndefined();
        s = resolve(cast.state);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'bear')).toBe(false); // 2/2 took 3 → dead
        expect(s.fields.battlefield.player_2!.find(c => c.id === 'wurm')!.counters!.damage).toBe(3); // 15/15 survives
    });

    it('burn-opponents chosen three times deals 6 (2×3) to the opponent', () => {
        let s = makeState({
            floating: { player_1: 'RRRR', player_2: '' },
            hand: { player_1: [mtgCard('fc', 'fiery_confluence')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'fc', modes: ['burn_opponents', 'burn_opponents', 'burn_opponents'], modeTargets: [null, null, null], targets: [] });
        expect(cast.error).toBeUndefined();
        s = resolve(cast.state);
        expect(s.counters.health.player_2).toBe(14); // 20 - 6
        expect(s.counters.health.player_1).toBe(20); // controller untouched
    });

    it('BATCHED: destroy two DIFFERENT artifacts in one resolution + 2 to the opponent', () => {
        let s = makeState({
            floating: { player_1: 'RRRR', player_2: '' },
            hand: { player_1: [mtgCard('fc', 'fiery_confluence')], player_2: [] },
            battlefield: { player_2: [rock('r1'), rock('r2')], player_1: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', {
            cardId: 'fc', modes: ['destroy_artifact', 'destroy_artifact', 'burn_opponents'],
            modeTargets: ['r1', 'r2', null], targets: ['r1', 'r2'],
        });
        expect(cast.error).toBeUndefined();
        s = resolve(cast.state);
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'r1')).toBe(false);
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'r2')).toBe(false); // both gone — no sibling collision
        expect(s.fields.graveyard.player_2!.filter(c => c.id === 'r1' || c.id === 'r2')).toHaveLength(2);
        expect(s.counters.health.player_2).toBe(18); // 2 damage from the third mode
    });

    it('mixed one-of-each: 1 to each creature, 2 to opponent, destroy the artifact', () => {
        let s = makeState({
            floating: { player_1: 'RRRR', player_2: '' },
            hand: { player_1: [mtgCard('fc', 'fiery_confluence')], player_2: [] },
            battlefield: { player_1: [readyCreature('wurm', 'worldspine_wurm')], player_2: [rock('r1')] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', {
            cardId: 'fc', modes: ['burn_creatures', 'burn_opponents', 'destroy_artifact'],
            modeTargets: [null, null, 'r1'], targets: ['r1'],
        });
        expect(cast.error).toBeUndefined();
        s = resolve(cast.state);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'wurm')!.counters!.damage).toBe(1);
        expect(s.counters.health.player_2).toBe(18);
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'r1')).toBe(false);
    });

    it('rejects a destroy mode aimed at a non-artifact and requires exactly three modes', () => {
        const s = makeState({
            floating: { player_1: 'RRRR', player_2: '' },
            hand: { player_1: [mtgCard('fc', 'fiery_confluence')], player_2: [] },
            battlefield: { player_2: [readyCreature('bear', 'grizzly_bears')], player_1: [] },
        });
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'fc', modes: ['destroy_artifact', 'burn_opponents', 'burn_opponents'], modeTargets: ['bear', null, null], targets: ['bear'] }).error).toBeDefined();
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'fc', modes: ['burn_opponents', 'burn_opponents'], modeTargets: [null, null], targets: [] }).error).toBeDefined();
    });

    it('empty universe: burn-creatures thrice with no creatures resolves harmlessly', () => {
        let s = makeState({
            floating: { player_1: 'RRRR', player_2: '' },
            hand: { player_1: [mtgCard('fc', 'fiery_confluence')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'fc', modes: ['burn_creatures', 'burn_creatures', 'burn_creatures'], modeTargets: [null, null, null], targets: [] });
        expect(cast.error).toBeUndefined();
        s = resolve(cast.state);
        expect(s.counters.health.player_2).toBe(20); // creatures-only mode never touches players
        expect(s.fields.stack).toHaveLength(0);
    });
});
