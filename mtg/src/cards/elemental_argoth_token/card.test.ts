// Per-card oracle test, co-located with the card def. Stats (5/3 green) come
// from the printed spawner (Titania, Protector of Argoth: "create a 5/3
// green Elemental creature token") — the token's own oracle.json carries no
// power/toughness since Scryfall doesn't emit them for bare token entries.
import { makeState, readyCreature, calculatePower, calculateToughness, instanceColors, currentSubtypes } from '../../tests/harness.js';

describe('Elemental token (Argoth) — 5/3 green Elemental', () => {
    it('is a 5/3 green Elemental', () => {
        const s = makeState({
            battlefield: { player_1: [readyCreature('e1', 'elemental_argoth_token')], player_2: [] },
        });
        const e = s.fields.battlefield.player_1!.find(c => c.id === 'e1')!;
        expect(currentSubtypes(s, e as Parameters<typeof currentSubtypes>[1])).toEqual(['Elemental']);
        expect(calculatePower(s, e as Parameters<typeof calculatePower>[1])).toBe(5);
        expect(calculateToughness(s, e as Parameters<typeof calculateToughness>[1])).toBe(3);
        expect(instanceColors(e as Parameters<typeof instanceColors>[0])).toEqual(['G']);
    });
});
