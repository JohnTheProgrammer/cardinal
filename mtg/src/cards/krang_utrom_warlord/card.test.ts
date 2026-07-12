import { MState, makeState, mtgCard, hasKeyword } from '../../tests/harness.js';

describe('Krang, Utrom Warlord — 9/9 flying/trample/indestructible/haste; grants those to OTHER artifact creatures you control', () => {
    it('grants flying/trample/indestructible/haste to another artifact creature you control, but not to a non-artifact creature or an opponent\'s artifact creature', () => {
        let s = makeState({
            battlefield: {
                player_1: [
                    { ...mtgCard('krang', 'krang_utrom_warlord'), counters: { tapped: false, summoningSickness: false, damage: 0 } },
                    { ...mtgCard('phy', 'phyrexian_token'), counters: { tapped: false, summoningSickness: false, damage: 0 } }, // artifact creature
                    { ...mtgCard('elf', 'llanowar_elves'), counters: { tapped: false, summoningSickness: false, damage: 0 } }, // not an artifact
                ],
                player_2: [
                    { ...mtgCard('opp_phy', 'phyrexian_token'), counters: { tapped: false, summoningSickness: false, damage: 0 } },
                ],
            },
        });
        // Hand-built boards skip registerPrintedAbilities — seed the aura-style
        // static-ability effect row manually (no targetId: matchTarget selects
        // beneficiaries live).
        s = { ...s, effects: [
            { instanceId: 'warlord_krang', sourceInstanceId: 'krang', sourceTemplateId: 'krang_utrom_warlord', kind: 'modifier', key: 'warlord', order: 0 },
        ] } as MState;
        const myArtifact = s.fields.battlefield.player_1!.find(c => c.id === 'phy')!;
        expect(hasKeyword(s, myArtifact, 'flying')).toBe(true);
        expect(hasKeyword(s, myArtifact, 'trample')).toBe(true);
        expect(hasKeyword(s, myArtifact, 'indestructible')).toBe(true);
        expect(hasKeyword(s, myArtifact, 'haste')).toBe(true);

        const myElf = s.fields.battlefield.player_1!.find(c => c.id === 'elf')!;
        expect(hasKeyword(s, myElf, 'flying')).toBe(false); // not an artifact creature

        const oppArtifact = s.fields.battlefield.player_2!.find(c => c.id === 'opp_phy')!;
        expect(hasKeyword(s, oppArtifact, 'flying')).toBe(false); // not "you control"

        // Krang himself is excluded from "OTHER" but already has the keywords printed.
        const krang = s.fields.battlefield.player_1!.find(c => c.id === 'krang')!;
        expect(hasKeyword(s, krang, 'flying')).toBe(true);
    });
});
