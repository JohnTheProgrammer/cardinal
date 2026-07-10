// Per-card oracle test, co-located with the card def.
import { makeState, mtgCard, act, drainStack, calculatePower, calculateToughness, hasKeyword, MtgCardInstance } from '../../tests/harness.js';

describe('Pinnacle Emissary — artifact-cast Drones; Warp {U/R}', () => {
    const onField = (id: string, entityId: string, counters: Record<string, unknown> = { tapped: false, summoningSickness: false, damage: 0 }) =>
        ({ ...mtgCard(id, entityId), counters }) as MtgCardInstance;
    const trigRow = (iid: string, src: string, tpl: string, key: string) =>
        ({ instanceId: iid, sourceInstanceId: src, sourceTemplateId: tpl, key, kind: 'trigger' as const, order: 0 });

    it('casting an artifact spell makes a 1/1 flying Drone; a NON-artifact spell does not', () => {
        let s = makeState({
            floating: { player_1: 'R', player_2: '' },
            hand: { player_1: [mtgCard('mox', 'mox_pearl'), mtgCard('bolt', 'lightning_bolt')], player_2: [] },
            battlefield: { player_1: [onField('pin', 'pinnacle_emissary')], player_2: [] },
        });
        s = { ...s, effects: [trigRow('assemble_pin', 'pin', 'pinnacle_emissary', 'assemble')] } as typeof s;
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'mox' }).state; // {0} artifact spell
        s = drainStack(s);
        const drones = s.fields.battlefield.player_1!.filter(c => c.entityId === 'drone_token');
        expect(drones).toHaveLength(1);
        expect(calculatePower(s, drones[0]!)).toBe(1);
        expect(calculateToughness(s, drones[0]!)).toBe(1);
        expect(hasKeyword(s, drones[0]!, 'flying')).toBe(true);

        // A non-artifact spell (Lightning Bolt) does NOT trigger a second Drone.
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'bolt', targets: ['player_2'] });
        expect(cast.error).toBeUndefined();
        s = drainStack(cast.state);
        expect(s.fields.battlefield.player_1!.filter(c => c.entityId === 'drone_token')).toHaveLength(1); // still just one
    });

    it('a Warp-cast Emissary still enters as a 3/3 and its artifact-cast trigger keeps working before it is exiled at end step', () => {
        let s = makeState({
            floating: { player_1: 'UR', player_2: '' }, // Warp {U/R} — either color pays the hybrid pip
            hand: { player_1: [mtgCard('pin', 'pinnacle_emissary'), mtgCard('mox', 'mox_pearl')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'pin', method: 'warp' });
        expect(cast.error).toBeUndefined();
        s = drainStack(cast.state);
        const pin = s.fields.battlefield.player_1!.find(c => c.id === 'pin')!;
        expect(pin).toBeDefined();
        expect(calculatePower(s, pin)).toBe(3);
        expect(calculateToughness(s, pin)).toBe(3);
        // Its own "whenever you cast an artifact spell" trigger registered on
        // entry (warp is still a real cast through the normal entry pipeline).
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'mox' }).state;
        s = drainStack(s);
        expect(s.fields.battlefield.player_1!.some(c => c.entityId === 'drone_token')).toBe(true);
    });
});
