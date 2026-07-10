// Per-card oracle test, co-located with the card def. This is the shared
// facedown-creature backing (FACE_DOWN_CREATURE_ID) minted by manifest/morph
// mechanics elsewhere in the pool — a nameless, colorless 2/2 vanilla body.
import { makeState, readyCreature, calculatePower, calculateToughness, declareAttackers } from '../../tests/harness.js';
import { FACE_DOWN_CREATURE_ID } from '../../utils.js';

describe('Face-down creature — the 2/2 manifest/morph backing', () => {
    it('is a nameless, colorless 2/2 creature with no subtypes', () => {
        const s = makeState({
            battlefield: { player_1: [readyCreature('fd', FACE_DOWN_CREATURE_ID)], player_2: [] },
        });
        const fd = s.fields.battlefield.player_1!.find(c => c.id === 'fd')!;
        expect(fd.name).toBe('');
        expect(fd.entityId).toBe(FACE_DOWN_CREATURE_ID);
        expect(calculatePower(s, fd as Parameters<typeof calculatePower>[1])).toBe(2);
        expect(calculateToughness(s, fd as Parameters<typeof calculateToughness>[1])).toBe(2);
    });

    it('can attack as a plain 2/2', () => {
        let s = makeState({
            activePlayerId: 'player_1', phaseId: 'combat_attackers',
            battlefield: { player_1: [readyCreature('fd', FACE_DOWN_CREATURE_ID)], player_2: [] },
        });
        const res = declareAttackers(s, 'player_1', ['fd']);
        expect(res.error).toBeUndefined();
        expect(res.state.fields.battlefield.player_1!.find(c => c.id === 'fd')!.counters!.attacking).toBe(true);
    });
});
