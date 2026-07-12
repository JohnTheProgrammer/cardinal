// Per-card oracle test, co-located with the card def.
// Oracle: token — "This token gets +1/+1 for each artifact you control."
// (a characteristic-defining ability at layer 7c; base 0/0, counts itself.)
import { MState, mtgCard, makeState, calculatePower, calculateToughness } from '../../tests/harness.js';

// The CDA modifier ('artifact_cda') is registered as an effect row by
// registerPrintedAbilities on real entry — a hand-built board never runs
// that pipeline, so it's seeded manually (self-targeting, per
// registerEntityEffects' non-aura modifier shape: targetId = the source itself).
const withCda = (s: MState, id: string): MState => ({
    ...s,
    effects: [...(s.effects ?? []), {
        instanceId: `artifact_cda_${id}`, sourceInstanceId: id, sourceTemplateId: 'urza_construct_token',
        kind: 'modifier', key: 'artifact_cda', order: 0, targetId: id,
    }],
} as MState);

describe("Construct (Urza's Construct token)", () => {
    it('is a 1/1 counting only itself when no other artifacts are controlled', () => {
        let s = makeState({
            battlefield: { player_1: [{ ...mtgCard('c1', 'urza_construct_token'), isToken: true, counters: { tapped: false, summoningSickness: false, damage: 0 } }], player_2: [] },
        });
        s = withCda(s, 'c1');
        const c = s.fields.battlefield.player_1!.find(x => x.id === 'c1')!;
        expect(calculatePower(s, c)).toBe(1);
        expect(calculateToughness(s, c)).toBe(1);
    });

    it('grows by +1/+1 for each OTHER artifact its controller controls', () => {
        let s = makeState({
            battlefield: {
                player_1: [
                    { ...mtgCard('c1', 'urza_construct_token'), isToken: true, counters: { tapped: false, summoningSickness: false, damage: 0 } },
                    { ...mtgCard('map', 'expedition_map'), counters: { tapped: false } }, // artifact #2
                    { ...mtgCard('clue', 'clue_token'), isToken: true, counters: {} },     // artifact #3
                ],
                player_2: [],
            },
        });
        s = withCda(s, 'c1');
        const c = s.fields.battlefield.player_1!.find(x => x.id === 'c1')!;
        expect(calculatePower(s, c)).toBe(3); // itself + map + clue
        expect(calculateToughness(s, c)).toBe(3);
    });

    it("does NOT count an opponent's artifacts", () => {
        let s = makeState({
            battlefield: {
                player_1: [{ ...mtgCard('c1', 'urza_construct_token'), isToken: true, counters: { tapped: false, summoningSickness: false, damage: 0 } }],
                player_2: [{ ...mtgCard('map', 'expedition_map'), counters: { tapped: false } }],
            },
        });
        s = withCda(s, 'c1');
        const c = s.fields.battlefield.player_1!.find(x => x.id === 'c1')!;
        expect(calculatePower(s, c)).toBe(1); // opponent's Map doesn't count
    });
});
