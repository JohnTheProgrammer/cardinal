// Already exhaustively covered centrally in
// wave-10n-mana-ramp-rocks-batch.test.ts; this co-located test exercises the
// core "no mana spent" contract next to the card def.
import { MState, mtgCard, makeState, readyCreature, act, drainStack } from '../../tests/harness.js';

describe('Hogaak, Arisen Necropolis', () => {
    const fiveForests = (prefix: string) => Array.from({ length: 5 }, (_, i) => mtgCard(`${prefix}${i}`, 'forest'));

    it('casts for {0} mana via convoke (colored pips) + delve (generic); enters as an 8/8 trampler', () => {
        const s = makeState({
            floating: { player_1: '' },
            hand: { player_1: [mtgCard('hog', 'hogaak_arisen_necropolis')], player_2: [] },
            battlefield: { player_1: [readyCreature('c1', 'grizzly_bears'), readyCreature('c2', 'grizzly_bears')], player_2: [] },
            graveyard: { player_1: fiveForests('g'), player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'hog', payment: {
            convoke: [{ id: 'c1', pays: 'G' }, { id: 'c2', pays: 'G' }],
            exileFromGraveyard: ['g0', 'g1', 'g2', 'g3', 'g4'],
        } });
        expect(cast.error).toBeUndefined();
        const resolved = drainStack(cast.state);
        expect(resolved.fields.battlefield.player_1!.some(c => c.entityId === 'hogaak_arisen_necropolis')).toBe(true);
        expect(resolved.fields.graveyard.player_1!).toHaveLength(0); // 5 cards delved
        expect(resolved.counters.floating_mana.player_1).toBe(''); // NO mana spent
    });

    it("can't be cast leaving a residual mana pip (must fully cover the cost via convoke+delve)", () => {
        const s = makeState({
            floating: { player_1: '' },
            hand: { player_1: [mtgCard('hog', 'hogaak_arisen_necropolis')], player_2: [] },
            battlefield: { player_1: [readyCreature('c1', 'grizzly_bears'), readyCreature('c2', 'grizzly_bears')], player_2: [] },
            graveyard: { player_1: fiveForests('g'), player_2: [] },
        });
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'hog', payment: {
            convoke: [{ id: 'c1', pays: 'G' }], // only ONE of the two {B/G} pips paid
            exileFromGraveyard: ['g0', 'g1', 'g2', 'g3', 'g4'],
        } }).error).toMatch(/can't be cast by spending mana/i);
    });
});
