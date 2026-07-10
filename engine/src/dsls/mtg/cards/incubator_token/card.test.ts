// Per-card oracle test for the Incubator token. Sunfall's "Incubate X"
// mints it: "Create an Incubator token with X +1/+1 counters on it and
// '{2}: Transform this token.' It transforms into a 0/0 Phyrexian artifact
// creature." (oracle.json on both sunfall and incubator_token/phyrexian_token.)
import { MState, mtgCard, makeState, readyCreature, act, drainStack, currentTypes, calculatePower, calculateToughness, instanceColors } from '../../tests/harness.js';

describe('Incubator token (minted by Sunfall)', () => {
    it('Sunfall exiles every creature and incubates X = creatures exiled, minting one artifact Incubator token with X +1/+1 counters', () => {
        let s = makeState({
            floating: { player_1: 'CCCWW', player_2: '' }, // {3}{W}{W}
            hand: { player_1: [mtgCard('sf', 'sunfall')], player_2: [] },
            battlefield: {
                player_1: [readyCreature('b1', 'grizzly_bears')],
                player_2: [readyCreature('b2', 'grizzly_bears'), readyCreature('b3', 'grizzly_bears')],
            },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'sf' });
        expect(cast.error).toBeUndefined();
        s = act(cast.state, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = drainStack(s);

        expect(s.fields.exile.player_1!.some(c => c.id === 'b1')).toBe(true);
        expect(s.fields.exile.player_2!.some(c => c.id === 'b2')).toBe(true);
        expect(s.fields.exile.player_2!.some(c => c.id === 'b3')).toBe(true);

        const inc = s.fields.battlefield.player_1!.find(c => c.entityId === 'incubator_token')!;
        expect(inc).toBeDefined();
        expect(inc.counters!.plus1).toBe(3); // X = 3 creatures exiled
        expect(currentTypes(s, inc)).toEqual(['artifact']); // not a creature until it transforms
        expect(instanceColors(inc)).toEqual([]); // colorless, like the real card
    });

    it("the token's own {2} ability transforms it into a 0/0 Phyrexian artifact creature, preserving its +1/+1 counters", () => {
        let s = makeState({
            floating: { player_1: 'CCCWWCC', player_2: '' }, // {3}{W}{W} for Sunfall + {2} for the hatch
            hand: { player_1: [mtgCard('sf', 'sunfall')], player_2: [] },
            battlefield: { player_1: [readyCreature('b1', 'grizzly_bears')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'sf' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        s = drainStack(s);

        const inc = s.fields.battlefield.player_1!.find(c => c.entityId === 'incubator_token')!;
        expect(inc.counters!.plus1).toBe(1); // X = 1

        const hatch = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: inc.id, abilityKey: 'hatch' });
        expect(hatch.error).toBeUndefined();
        s = drainStack(hatch.state);

        const bug = s.fields.battlefield.player_1!.find(c => c.id === inc.id)!; // same instance id — CR 707/711 transform
        expect(bug.entityId).toBe('phyrexian_token');
        expect(currentTypes(s, bug)).toEqual(expect.arrayContaining(['artifact', 'creature']));
        expect(calculatePower(s, bug)).toBe(1); // 0 base + the surviving +1/+1 counter
        expect(calculateToughness(s, bug)).toBe(1);
    });
});
