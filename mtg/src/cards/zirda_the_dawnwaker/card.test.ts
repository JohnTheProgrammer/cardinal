// Per-card oracle test for Zirda, the Dawnwaker — "Abilities you activate that
// aren't mana abilities cost {2} less to activate (never below one mana). {1},
// {T}: Target creature can't block this turn." (The Companion clause is a
// deck-construction rule, not an in-game action, so it's not exercised here.)
import { mtgCard, makeState, readyCreature, act, hasKeyword } from '../../tests/harness.js';

describe('Zirda, the Dawnwaker — ability cost reduction + a can\'t-block ability', () => {
    it("shaves {2} off a non-mana activated ability (Basalt Monolith's {3} untap → {1})", () => {
        const withZirda = makeState({
            floating: { player_1: 'C', player_2: '' }, // only {1} available
            battlefield: { player_1: [
                readyCreature('z', 'zirda_the_dawnwaker'),
                { ...mtgCard('rock', 'basalt_monolith'), counters: { tapped: true } },
            ], player_2: [] },
        });
        // With Zirda, {3} → {1}: payable from a single {C}.
        expect(act(withZirda, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'rock', abilityKey: 'untap' }).error).toBeUndefined();

        // Without Zirda the same ability still costs {3} — {1} is not enough.
        const noZirda = makeState({
            floating: { player_1: 'C', player_2: '' },
            battlefield: { player_1: [{ ...mtgCard('rock', 'basalt_monolith'), counters: { tapped: true } }], player_2: [] },
        });
        expect(act(noZirda, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'rock', abilityKey: 'untap' }).error).toBeDefined();
    });

    it("{1}, {T}: target creature can't block this turn", () => {
        let s = makeState({
            floating: { player_1: 'C', player_2: '' },
            battlefield: { player_1: [readyCreature('z', 'zirda_the_dawnwaker')], player_2: [readyCreature('foe', 'birds_of_paradise')] },
        });
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'z', abilityKey: 'rouse', targets: ['foe'] });
        expect(r.error).toBeUndefined();
        s = r.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // ability resolves → drowsy modifier
        const foe = s.fields.battlefield.player_2!.find(c => c.id === 'foe')!;
        expect(hasKeyword(s, foe, 'cantBlock')).toBe(true);
    });
});
