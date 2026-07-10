// Per-card oracle test, co-located with the card def. Hand-built boards skip
// registerPrintedAbilities, so the self-targeting "assembly" modifier row is
// seeded by hand (the documented convention — see cube-wave-2-combat-
// keywords-removal.test.ts's CDA rows).
import { MState, makeState, mtgCard, readyCreature, calculatePower, calculateToughness } from '../../tests/harness.js';

describe('Construct token — +1/+1 for each artifact you control', () => {
    const withAssembly = (s: MState) => ({
        ...s,
        effects: [
            ...(s.effects ?? []),
            { instanceId: 'assembly_c', sourceInstanceId: 'c', sourceTemplateId: 'construct_token', kind: 'modifier', key: 'assembly', order: 0, targetId: 'c' },
        ],
    } as MState);

    it('is 0/0 base, growing by 1/1 per artifact you control (counting itself)', () => {
        let s = makeState({
            battlefield: { player_1: [readyCreature('c', 'construct_token')], player_2: [] },
        });
        s = withAssembly(s);
        const c = s.fields.battlefield.player_1!.find(x => x.id === 'c')!;
        // The Construct itself is an artifact creature: base 0/0 + 1 (itself) = 1/1.
        expect(calculatePower(s, c as Parameters<typeof calculatePower>[1])).toBe(1);
        expect(calculateToughness(s, c as Parameters<typeof calculateToughness>[1])).toBe(1);
    });

    it('grows with each additional artifact controlled', () => {
        let s = makeState({
            battlefield: { player_1: [
                readyCreature('c', 'construct_token'),
                { ...mtgCard('sol', 'sol_ring'), counters: { tapped: false } },
                { ...mtgCard('map', 'expedition_map'), counters: { tapped: false } },
            ], player_2: [] },
        });
        s = withAssembly(s);
        const c = s.fields.battlefield.player_1!.find(x => x.id === 'c')!;
        // Itself + Sol Ring + Expedition Map = 3 artifacts → 3/3.
        expect(calculatePower(s, c as Parameters<typeof calculatePower>[1])).toBe(3);
        expect(calculateToughness(s, c as Parameters<typeof calculateToughness>[1])).toBe(3);
    });
});
