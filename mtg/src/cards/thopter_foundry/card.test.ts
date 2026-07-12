// Per-card oracle test for Thopter Foundry: "{1}, Sacrifice a nontoken
// artifact: Create a 1/1 blue Thopter artifact creature token with flying.
// You gain 1 life."
import { MState, mtgCard, makeState, act, drainStack, MtgCardInstance } from '../../tests/harness.js';

const onField = (id: string, entityId: string, counters: Record<string, unknown> = { tapped: false }) =>
    ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;

describe('Thopter Foundry — {1}, sac a nontoken artifact: make a 1/1 flying Thopter, gain 1 life', () => {
    it('sacrifices a nontoken artifact, mints a 1/1 blue flying Thopter, and gains 1 life', () => {
        let s = makeState({
            floating: { player_1: 'C', player_2: '' },
            health: { player_1: 20, player_2: 20 },
            battlefield: { player_1: [onField('foundry', 'thopter_foundry'), onField('feed', 'mind_stone')], player_2: [] },
        });
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'foundry', abilityKey: 'forge', payment: { sacrifice: ['feed'] } });
        expect(res.error).toBeUndefined();
        s = drainStack(res.state);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'feed')).toBe(false); // sacrificed
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'feed')).toBe(true);
        const thopter = s.fields.battlefield.player_1!.find(c => c.entityId === 'thopter_token');
        expect(thopter).toBeDefined();
        expect(s.counters.health.player_1).toBe(21);
    });

    it('rejects sacrificing a token artifact as payment', () => {
        let s = makeState({
            floating: { player_1: 'C', player_2: '' },
            battlefield: { player_1: [
                onField('foundry', 'thopter_foundry'),
                { ...onField('tok', 'thopter_token'), isToken: true } as MtgCardInstance,
            ], player_2: [] },
        });
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'foundry', abilityKey: 'forge', payment: { sacrifice: ['tok'] } });
        expect(res.error).toBeTruthy();
    });

    // BATCHED: two activations off two nontoken artifacts each mint a
    // distinct Thopter — no PLACE_ENTITY id collision.
    it('two activations mint two distinct Thopters', () => {
        let s = makeState({
            floating: { player_1: 'CC', player_2: '' },
            battlefield: { player_1: [
                onField('foundry', 'thopter_foundry'),
                onField('f1', 'mind_stone'), onField('f2', 'mind_stone'),
            ], player_2: [] },
        });
        const r1 = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'foundry', abilityKey: 'forge', payment: { sacrifice: ['f1'] } });
        expect(r1.error).toBeUndefined();
        const r2 = act(r1.state, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'foundry', abilityKey: 'forge', payment: { sacrifice: ['f2'] } });
        expect(r2.error).toBeUndefined();
        s = drainStack(r2.state);
        expect(s.fields.battlefield.player_1!.filter(c => c.entityId === 'thopter_token')).toHaveLength(2);
    });
});
