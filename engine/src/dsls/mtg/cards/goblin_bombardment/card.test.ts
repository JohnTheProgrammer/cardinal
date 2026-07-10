import { MState, mtgCard, makeState, readyCreature, act, drainStack } from '../../tests/harness.js';

describe('Goblin Bombardment', () => {
    it('sacrifice a creature: 1 damage to any target', () => {
        let s = makeState({
            battlefield: { player_1: [{ ...mtgCard('gb', 'goblin_bombardment'), counters: {} }, readyCreature('c1', 'grizzly_bears')], player_2: [] },
        });
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'gb', abilityKey: 'bombard', targets: ['player_2'], payment: { sacrifice: ['c1'] } });
        expect(res.error).toBeUndefined();
        s = res.state;
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'c1')).toBe(false); // sacrificed
        s = drainStack(s);
        expect(s.counters.health.player_2).toBe(19);
    });

    it('can be activated repeatedly, once per creature sacrificed, to kill a small creature', () => {
        let s = makeState({
            battlefield: {
                player_1: [{ ...mtgCard('gb', 'goblin_bombardment'), counters: {} }, readyCreature('c1', 'grizzly_bears'), readyCreature('c2', 'grizzly_bears')],
                player_2: [readyCreature('target', 'grizzly_bears')],
            },
        });
        s = drainStack(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'gb', abilityKey: 'bombard', targets: ['target'], payment: { sacrifice: ['c1'] } }).state);
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'target')).toBe(true); // 1 damage, still alive (2 toughness)
        s = drainStack(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'gb', abilityKey: 'bombard', targets: ['target'], payment: { sacrifice: ['c2'] } }).state);
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'target')).toBe(false); // 2nd point of damage kills it
    });

    it('requires sacrificing a creature — cannot activate with none to sacrifice', () => {
        const s = makeState({
            battlefield: { player_1: [{ ...mtgCard('gb', 'goblin_bombardment'), counters: {} }], player_2: [] },
        });
        expect(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'gb', abilityKey: 'bombard', targets: ['player_2'] }).error).toBeDefined();
    });
});
