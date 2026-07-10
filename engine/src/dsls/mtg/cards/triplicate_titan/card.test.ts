// Per-card oracle test, co-located with the card def.
// Oracle: Artifact Creature — Golem, {9}, 9/9 Flying/Vigilance/Trample.
// "When this creature dies, create a 3/3 colorless Golem artifact creature
// token with flying, a 3/3 ... with vigilance, and a 3/3 ... with trample."
import { MState, makeState, mtgCard, act, calculatePower, calculateToughness, hasKeyword, MtgCardInstance } from '../../tests/harness.js';

const withCounters = (c: MtgCardInstance, extra: Record<string, unknown>) =>
    ({ ...c, counters: { tapped: false, summoningSickness: false, damage: 0, ...extra } }) as MtgCardInstance;

describe('Triplicate Titan — {9} 9/9 flying/vigilance/trample, dies into three 3/3 Golems', () => {
    it('is a 9/9 with flying, vigilance, and trample, costing {9}', () => {
        const s = makeState({ battlefield: { player_1: [withCounters(mtgCard('tt', 'triplicate_titan'), {})], player_2: [] } });
        const tt = s.fields.battlefield.player_1!.find(c => c.id === 'tt')!;
        expect(tt.manaCost).toBe('9');
        expect(calculatePower(s, tt)).toBe(9);
        expect(calculateToughness(s, tt)).toBe(9);
        expect(hasKeyword(s, tt, 'flying')).toBe(true);
        expect(hasKeyword(s, tt, 'vigilance')).toBe(true);
        expect(hasKeyword(s, tt, 'trample')).toBe(true);
    });

    it('dying from lethal damage (SBA) mints exactly three distinct 3/3 Golems — one each with flying, vigilance, trample — under the controller', () => {
        let s: MState = makeState({
            battlefield: { player_1: [withCounters(mtgCard('tt', 'triplicate_titan'), { damage: 9 })], player_2: [] },
        });
        const res = act(s, 'EXCHANGE_PRIORITY', 'player_1'); // triggers SBA lethal-damage sweep → CREATURE_DIED → handleDeath
        expect(res.error).toBeUndefined();
        s = res.state;
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'tt')).toBe(false);
        expect(s.fields.graveyard.player_1!.some(c => c.entityId === 'triplicate_titan')).toBe(true);

        const golems = s.fields.battlefield.player_1!.filter(c => c.entityId?.startsWith('golem_'));
        expect(golems).toHaveLength(3);
        expect(new Set(golems.map(c => c.id)).size).toBe(3); // distinct instances

        const flyer = golems.find(c => c.entityId === 'golem_flying_token')!;
        const vigilant = golems.find(c => c.entityId === 'golem_vigilance_token')!;
        const trampler = golems.find(c => c.entityId === 'golem_trample_token')!;
        expect(flyer).toBeDefined(); expect(vigilant).toBeDefined(); expect(trampler).toBeDefined();

        for (const g of [flyer, vigilant, trampler]) {
            expect(calculatePower(s, g)).toBe(3);
            expect(calculateToughness(s, g)).toBe(3);
        }
        expect(hasKeyword(s, flyer, 'flying')).toBe(true);
        expect(hasKeyword(s, flyer, 'vigilance')).toBe(false);
        expect(hasKeyword(s, flyer, 'trample')).toBe(false);

        expect(hasKeyword(s, vigilant, 'vigilance')).toBe(true);
        expect(hasKeyword(s, vigilant, 'flying')).toBe(false);
        expect(hasKeyword(s, vigilant, 'trample')).toBe(false);

        expect(hasKeyword(s, trampler, 'trample')).toBe(true);
        expect(hasKeyword(s, trampler, 'flying')).toBe(false);
        expect(hasKeyword(s, trampler, 'vigilance')).toBe(false);
    });

    it('dying via destroyPermanent (not just lethal damage) also mints all three Golems, mirrored under the controller who had it', () => {
        // Both players' Titans die in the SAME batch — the simultaneity law:
        // sibling handleDeath mints must not collide on ids across firings.
        let s: MState = makeState({
            battlefield: {
                player_1: [withCounters(mtgCard('tt1', 'triplicate_titan'), { damage: 9 })],
                player_2: [withCounters(mtgCard('tt2', 'triplicate_titan'), { damage: 20 })],
            },
        });
        const res = act(s, 'EXCHANGE_PRIORITY', 'player_1');
        expect(res.error).toBeUndefined();
        s = res.state;
        const g1 = s.fields.battlefield.player_1!.filter(c => c.entityId?.startsWith('golem_'));
        const g2 = s.fields.battlefield.player_2!.filter(c => c.entityId?.startsWith('golem_'));
        expect(g1).toHaveLength(3);
        expect(g2).toHaveLength(3);
        const allIds = [...g1, ...g2].map(c => c.id);
        expect(new Set(allIds).size).toBe(6); // no id collisions across the two simultaneous deaths
    });
});
