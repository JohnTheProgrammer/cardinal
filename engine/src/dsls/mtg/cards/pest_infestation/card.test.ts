// Per-card oracle test, co-located with the card def.
import { makeState, mtgCard, act } from '../../tests/harness.js';

describe('Pest Infestation — destroy up to X target artifacts/enchantments; create twice X Pests', () => {
    const onField = (id: string, entityId: string) => ({ ...mtgCard(id, entityId), counters: {} });

    it('X=2: destroys a normal artifact, but an INDESTRUCTIBLE one survives (routes through destroyPermanent) — and mints 2X=4 Pests regardless (CR 608.2b/c)', () => {
        let s = makeState({
            floating: { player_1: 'GGGGGG', player_2: '' }, // XXG, X=2 → 4 generic + G = 5
            hand: { player_1: [mtgCard('pi', 'pest_infestation')], player_2: [] },
            battlefield: {
                player_1: [],
                // sol-ring-alike normal artifact + The One Ring (printed indestructible).
                player_2: [onField('rock', 'mind_stone'), onField('ring', 'the_one_ring')],
            },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'pi', x: 2, targets: ['rock', 'ring'] });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'rock')).toBe(false); // destroyed
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'rock')).toBe(true);
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'ring')).toBe(true); // indestructible survives
        const pests = s.fields.battlefield.player_1!.filter(c => c.entityId === 'pest_token');
        expect(pests).toHaveLength(4); // twice X, independent of how many actually died
        for (const p of pests) {
            expect(p.name).toBe('Pest');
            expect(p.power).toBeUndefined(); // stats come off the template via getCardBehavior, not the instance
        }
    });

    it("'up to X' — X=0 destroys nothing and makes zero Pests (a legal, if pointless, cast)", () => {
        let s = makeState({
            floating: { player_1: 'G', player_2: '' }, // XXG, X=0 → just G
            hand: { player_1: [mtgCard('pi', 'pest_infestation')], player_2: [] },
            battlefield: { player_1: [], player_2: [onField('rock', 'mind_stone')] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'pi', x: 0, targets: [] });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'rock')).toBe(true); // untouched
        expect(s.fields.battlefield.player_1!.filter(c => c.entityId === 'pest_token')).toHaveLength(0);
    });

    it('rejects targeting a creature (only artifacts and/or enchantments are legal)', () => {
        const s = makeState({
            floating: { player_1: 'GGG', player_2: '' },
            hand: { player_1: [mtgCard('pi', 'pest_infestation')], player_2: [] },
            battlefield: { player_1: [], player_2: [{ ...mtgCard('bear', 'hired_claw'), counters: { tapped: false, summoningSickness: false, damage: 0 } }] },
        });
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'pi', x: 1, targets: ['bear'] }).error).toBeDefined();
    });
});
