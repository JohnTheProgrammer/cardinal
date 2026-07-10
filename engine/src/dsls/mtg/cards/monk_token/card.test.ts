// Per-card oracle test for the (red) prowess Monk token minted by Jaya, Fiery
// Negotiator's +1: "Create a 1/1 red Monk creature token with prowess."
//
// BUG FOUND & FIXED: card.ts had no `colors` field, so `cardColors` fell back
// to parsing `manaCost` (undefined for a token) → the minted Monk came out
// COLORLESS instead of red. Fixed by adding `colors: ['R']`. Revert check: the
// `instanceColors(monk)` assertion below fails (`[]` instead of `['R']`)
// without the fix.
import { MState, mtgCard, makeState, act, drainStack, calculatePower, calculateToughness, instanceColors, currentTypes, currentSubtypes, MtgCardInstance } from '../../tests/harness.js';

const walker = (id: string, loyalty: number) =>
    ({ ...mtgCard(id, 'jaya_fiery_negotiator'), counters: { loyalty, activations_loyalty: 0 } }) as MtgCardInstance;
const resolve = (s: MState) => {
    s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
    return act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
};

describe('Monk token with prowess (minted by Jaya, Fiery Negotiator)', () => {
    it("+1 creates a 1/1 RED Monk creature token with prowess", () => {
        let s = makeState({
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
            battlefield: { player_1: [walker('jaya', 4)], player_2: [] },
        });
        const a = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'jaya', abilityKey: 'make_monk' });
        expect(a.error).toBeUndefined();
        s = drainStack(resolve(a.state));

        const monk = s.fields.battlefield.player_1!.find(c => c.entityId === 'monk_token')! as MtgCardInstance;
        expect(monk).toBeDefined();
        expect(currentTypes(s, monk)).toEqual(['creature']);
        expect(currentSubtypes(s, monk)).toEqual(['Monk']);
        expect(calculatePower(s, monk)).toBe(1);
        expect(calculateToughness(s, monk)).toBe(1);
        expect(instanceColors(monk)).toEqual(['R']); // the fixed field — was [] before the fix
    });

    it("the token's own prowess triggers off a later noncreature spell, buffing itself +1/+1 until end of turn", () => {
        let s = makeState({
            floating: { player_1: 'R', player_2: '' },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
            hand: { player_1: [mtgCard('shk', 'shock')], player_2: [] },
            battlefield: { player_1: [walker('jaya', 4)], player_2: [] },
        });
        const a = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'jaya', abilityKey: 'make_monk' });
        s = drainStack(resolve(a.state));
        const monk = s.fields.battlefield.player_1!.find(c => c.entityId === 'monk_token')!;
        expect(calculatePower(s, monk)).toBe(1);

        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'shk', targets: ['player_2'] });
        expect(cast.error).toBeUndefined();
        s = drainStack(resolve(cast.state));
        const monkAfter = s.fields.battlefield.player_1!.find(c => c.id === monk.id)!;
        expect(calculatePower(s, monkAfter)).toBe(2); // 1 base + 1 prowess
        expect(calculateToughness(s, monkAfter)).toBe(2);
    });

    // BATCHED (project convention): two red Monk tokens on the battlefield
    // must BOTH get their own independent prowess trigger off the SAME spell
    // cast — no id collision between the two mintAbilityOnStack calls sharing
    // one firing pass (spec §4.1a).
    it('two prowess Monks on the battlefield both buff off the SAME spell cast, independently', () => {
        let s = makeState({
            floating: { player_1: 'R', player_2: '' },
            hand: { player_1: [mtgCard('shk', 'shock')], player_2: [] },
            battlefield: {
                player_1: [
                    { ...mtgCard('m1', 'monk_token'), counters: { tapped: false, summoningSickness: false, damage: 0 } },
                    { ...mtgCard('m2', 'monk_token'), counters: { tapped: false, summoningSickness: false, damage: 0 } },
                ],
                player_2: [],
            },
        });
        s = {
            ...s,
            effects: [
                ...(s.effects ?? []),
                { instanceId: 'prowess_m1', sourceInstanceId: 'm1', sourceTemplateId: 'monk_token', kind: 'trigger', key: 'prowess', order: 0 },
                { instanceId: 'prowess_m2', sourceInstanceId: 'm2', sourceTemplateId: 'monk_token', kind: 'trigger', key: 'prowess', order: 0 },
            ] as NonNullable<MState['effects']>,
        };
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'shk', targets: ['player_2'] });
        expect(cast.error).toBeUndefined();
        s = drainStack(cast.state);
        const m1 = s.fields.battlefield.player_1!.find(c => c.id === 'm1')!;
        const m2 = s.fields.battlefield.player_1!.find(c => c.id === 'm2')!;
        expect(calculatePower(s, m1)).toBe(2);
        expect(calculateToughness(s, m1)).toBe(2);
        expect(calculatePower(s, m2)).toBe(2); // BOTH buffed, not just the first
        expect(calculateToughness(s, m2)).toBe(2);
    });
});
