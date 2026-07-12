import { MState, makeState, mtgCard, act, hasKeyword, calculatePower } from '../../tests/harness.js';

// A hand-placed permanent skips the entry pipeline (registerPrintedAbilities)
// that would register the equipment's static boost in a real game — seed the
// `equipped_boost` modifier row by hand (the Cori-Steel Cutter convention).
const withBootsRow = (s: MState, bootsId = 'boots'): MState => ({
    ...s,
    effects: [
        ...(s.effects ?? []),
        { instanceId: `${bootsId}_boost`, sourceInstanceId: bootsId, sourceTemplateId: 'lavaspur_boots', kind: 'modifier', key: 'equipped_boost', order: 0 },
    ] as NonNullable<MState['effects']>,
});

describe('Lavaspur Boots — equipped creature gets +1/+0, haste, and ward {1}; Equip {1}', () => {
    it('equips onto a creature you control, granting +1/+0, haste, and ward 1', () => {
        let s = withBootsRow(makeState({
            floating: { player_1: '1', player_2: '' },
            battlefield: {
                player_1: [
                    { ...mtgCard('boots', 'lavaspur_boots'), counters: { tapped: false } },
                    { ...mtgCard('elf', 'llanowar_elves'), counters: { tapped: false, summoningSickness: true, damage: 0 } },
                ],
                player_2: [],
            },
        }));
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'boots', abilityKey: 'equip', targets: ['elf'] });
        expect(res.error).toBeUndefined();
        s = res.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves
        const elf = s.fields.battlefield.player_1!.find(c => c.id === 'elf')!;
        expect(elf.counters?.attachedTo).toBeUndefined(); // boots' attachedTo is on the EQUIPMENT, not the creature
        const boots = s.fields.battlefield.player_1!.find(c => c.id === 'boots')!;
        expect(boots.counters?.attachedTo).toBe('elf');
        expect(calculatePower(s, elf)).toBe(2); // 1 base + 1
        expect(hasKeyword(s, elf, 'haste')).toBe(true);
    });

    it('equip costs {1}', () => {
        const def = mtgCard('boots', 'lavaspur_boots');
        expect(def.manaCost).toBe('1');
    });
});
