// Per-card oracle test for the Myr token. Oracle (Scryfall, source: token):
//   type_line "Artifact Creature — Myr", no printed text, 1/1, colorless.
// Minted by Myr Battlesphere's ETB ("create four 1/1 colorless Myr artifact
// creature tokens") — verified here via a real cast of Myr Battlesphere.
import { MState, mtgCard, makeState, readyCreature, act, drainStack, calculatePower, calculateToughness, currentTypes, currentSubtypes, hasKeyword, MtgCardInstance } from '../../tests/harness.js';

describe('Myr token — 1/1 colorless Artifact Creature — Myr', () => {
    it('is minted 1/1, colorless, artifact + creature, subtype Myr, by Battlesphere\'s ETB', () => {
        let s = makeState({
            floating: { player_1: 'CCCCCCC', player_2: '' }, // {7}
            hand: { player_1: [mtgCard('sph', 'myr_battlesphere')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'sph' }).state;
        s = drainStack(s); // Battlesphere resolves, then its assemble trigger mints the Myr
        const myrs = s.fields.battlefield.player_1!.filter(c => c.entityId === 'myr_token') as MtgCardInstance[];
        expect(myrs).toHaveLength(4);
        for (const m of myrs) {
            expect(m.name).toBe('Myr');
            expect((m as unknown as { isToken?: boolean }).isToken).toBe(true);
            const types = currentTypes(s, m);
            expect(types).toContain('artifact');
            expect(types).toContain('creature');
            expect(currentSubtypes(s, m)).toContain('Myr');
            expect(calculatePower(s, m)).toBe(1);
            expect(calculateToughness(s, m)).toBe(1);
            expect((m as unknown as { colors?: string[] }).colors ?? []).toEqual([]); // colorless
        }
    });

    it('hand-built: a vanilla body — no printed keywords, no granted abilities', () => {
        const s = makeState({ battlefield: { player_1: [readyCreature('m1', 'myr_token')], player_2: [] } });
        const m = s.fields.battlefield.player_1!.find(c => c.id === 'm1')! as MtgCardInstance;
        expect(calculatePower(s, m)).toBe(1);
        expect(calculateToughness(s, m)).toBe(1);
        for (const kw of ['flying', 'trample', 'haste', 'vigilance', 'lifelink', 'deathtouch', 'menace', 'reach', 'first_strike', 'indestructible']) {
            expect(hasKeyword(s, m, kw)).toBe(false);
        }
    });
});
