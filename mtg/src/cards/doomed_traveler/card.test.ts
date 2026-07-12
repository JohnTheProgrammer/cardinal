// Per-card oracle test for Doomed Traveler: "When this creature dies, create a
// 1/1 white Spirit creature token with flying." A look-back CREATURE_DIED
// trigger, so it must be registered (trigRow) and observed through a real
// death (Day of Judgment). Shared driver from the harness.
import { MState, mtgCard, makeState, readyCreature, act, drainStack, calculatePower, calculateToughness, hasKeyword, instanceColors, MtgCardInstance } from '../../tests/harness.js';

const trigRow = (iid: string, src: string) =>
    ({ instanceId: iid, sourceInstanceId: src, sourceTemplateId: 'doomed_traveler', key: 'afterlife', kind: 'trigger', order: 0 });

describe('Doomed Traveler — afterlife (dies → a 1/1 white flying Spirit)', () => {
    it('dies → creates one Spirit token under its controller with the right characteristics', () => {
        let s = makeState({
            floating: { player_1: 'WWWW', player_2: '' }, // Day of Judgment {2}{W}{W}
            hand: { player_1: [mtgCard('doj', 'day_of_judgment')], player_2: [] },
            battlefield: { player_1: [readyCreature('dt', 'doomed_traveler')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), trigRow('afterlife_dt', 'dt')] } as MState;

        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'doj' });
        expect(cast.error).toBeUndefined();
        s = drainStack(cast.state); // wipe resolves → afterlife fires → token minted

        expect(s.fields.graveyard.player_1!.some(c => c.id === 'dt')).toBe(true);
        const spirits = s.fields.battlefield.player_1!.filter(c => c.entityId === 'traveler_spirit');
        expect(spirits).toHaveLength(1);
        const spirit = spirits[0] as MtgCardInstance;
        expect(calculatePower(s, spirit)).toBe(1);
        expect(calculateToughness(s, spirit)).toBe(1);
        expect(hasKeyword(s, spirit, 'flying')).toBe(true);
    });

    // Oracle: a "1/1 WHITE Spirit". traveler_spirit/card.ts carries colors: ['W']
    // (the DIVERGENCE was resolved there — soldier/cat/inkling tokens set it too),
    // so the minted token is white.
    it('the Spirit is white (oracle: traveler_spirit carries colors:[W])', () => {
        let s = makeState({
            floating: { player_1: 'WWWW', player_2: '' },
            hand: { player_1: [mtgCard('doj', 'day_of_judgment')], player_2: [] },
            battlefield: { player_1: [readyCreature('dt', 'doomed_traveler')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), trigRow('afterlife_dt', 'dt')] } as MState;
        s = drainStack(act(s, 'CAST_SPELL', 'player_1', { cardId: 'doj' }).state);
        const spirit = s.fields.battlefield.player_1!.find(c => c.entityId === 'traveler_spirit') as MtgCardInstance;
        expect(instanceColors(spirit)).toEqual(['W']);
    });

    it('BATCHED: two Doomed Travelers dying to one Day of Judgment yield two Spirits (one ordering choice)', () => {
        let s = makeState({
            floating: { player_1: 'WWWW', player_2: '' },
            hand: { player_1: [mtgCard('doj', 'day_of_judgment')], player_2: [] },
            battlefield: { player_1: [readyCreature('dt1', 'doomed_traveler'), readyCreature('dt2', 'doomed_traveler')], player_2: [] },
        });
        s = { ...s, effects: [...(s.effects ?? []), trigRow('afterlife_dt1', 'dt1'), trigRow('afterlife_dt2', 'dt2')] } as MState;

        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'doj' });
        expect(cast.error).toBeUndefined();
        // Both deaths are ONE simultaneous batch → two afterlife firings.
        s = drainStack(cast.state);

        expect(s.fields.graveyard.player_1!.filter(c => c.id === 'dt1' || c.id === 'dt2')).toHaveLength(2);
        expect(s.fields.battlefield.player_1!.filter(c => c.entityId === 'traveler_spirit')).toHaveLength(2);
    });

    it("the token is born under the dying Traveler's controller, not the wiper's", () => {
        // player_1 wipes; the Traveler belongs to player_2, so player_2 gets the Spirit.
        let s = makeState({
            floating: { player_1: 'WWWW', player_2: '' },
            hand: { player_1: [mtgCard('doj', 'day_of_judgment')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('dt', 'doomed_traveler')] },
        });
        s = { ...s, effects: [...(s.effects ?? []), trigRow('afterlife_dt', 'dt')] } as MState;

        s = drainStack(act(s, 'CAST_SPELL', 'player_1', { cardId: 'doj' }).state);
        expect(s.fields.battlefield.player_2!.filter(c => c.entityId === 'traveler_spirit')).toHaveLength(1);
        expect(s.fields.battlefield.player_1!.some(c => c.entityId === 'traveler_spirit')).toBe(false);
    });
});
