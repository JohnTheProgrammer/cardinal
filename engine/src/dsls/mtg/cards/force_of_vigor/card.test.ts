// Per-card oracle test for Force of Vigor — "If it's not your turn, you may
// exile a green card from your hand rather than pay this spell's mana cost.
// Destroy up to two target artifacts and/or enchantments."
import { MState, mtgCard, makeState, readyCreature, act, MtgCardInstance } from '../../tests/harness.js';

const art = (id: string, entityId: string) => ({ ...mtgCard(id, entityId), counters: { tapped: false } }) as MtgCardInstance;
// Resolve a spell on the stack (both players pass).
const resolve = (s: MState) => act(act(s, 'EXCHANGE_PRIORITY', 'player_1').state, 'EXCHANGE_PRIORITY', 'player_2').state;
const gone = (s: MState, pid: string, id: string) => !(s.fields.battlefield[pid] || []).some(c => c.id === id);

describe('Force of Vigor', () => {
    it('hard cast (2GG) destroys TWO target artifacts/enchantments in one batch', () => {
        let s = makeState({
            floating: { player_1: '11GG', player_2: '' },
            hand: { player_1: [mtgCard('fov', 'force_of_vigor')], player_2: [] },
            battlefield: { player_2: [art('rock', 'chromatic_star'), art('ench', 'fastbond')] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'fov', targets: ['rock', 'ench'] });
        expect(cast.error).toBeUndefined();
        s = resolve(cast.state);
        // Both destroyed simultaneously (independent targets, one batch).
        expect(gone(s, 'player_2', 'rock')).toBe(true);
        expect(gone(s, 'player_2', 'ench')).toBe(true);
        expect(s.fields.graveyard.player_2!.map(c => c.id).sort()).toEqual(['ench', 'rock']);
    });

    it('PITCH: on an opponent\'s turn, exile a green card from hand instead of paying mana', () => {
        let s = makeState({
            activePlayerId: 'player_2', priority: 'player_1',
            floating: { player_1: '', player_2: '' }, // no mana at all — only the pitch can pay
            hand: { player_1: [mtgCard('fov', 'force_of_vigor'), mtgCard('elf', 'llanowar_elves')], player_2: [] },
            battlefield: { player_2: [art('rock', 'chromatic_star')] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'fov', targets: ['rock'], method: 'pitch', payment: { exileFromHand: ['elf'] } });
        expect(cast.error).toBeUndefined();
        expect(cast.state.fields.exile.player_1!.some(c => c.id === 'elf')).toBe(true); // green card pitched
        s = resolve(cast.state);
        expect(gone(s, 'player_2', 'rock')).toBe(true);
    });

    it('PITCH is unavailable on YOUR OWN turn', () => {
        const s = makeState({
            activePlayerId: 'player_1', priority: 'player_1',
            floating: { player_1: '', player_2: '' },
            hand: { player_1: [mtgCard('fov', 'force_of_vigor'), mtgCard('elf', 'llanowar_elves')], player_2: [] },
            battlefield: { player_2: [art('rock', 'chromatic_star')] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'fov', targets: ['rock'], method: 'pitch', payment: { exileFromHand: ['elf'] } });
        expect(cast.error).toBeTruthy(); // own turn → no pitch
    });

    it('"up to two": ONE target is legal', () => {
        let s = makeState({
            floating: { player_1: '11GG', player_2: '' },
            hand: { player_1: [mtgCard('fov', 'force_of_vigor')], player_2: [] },
            battlefield: { player_2: [art('rock', 'chromatic_star'), art('ench', 'fastbond')] },
        });
        s = resolve(act(s, 'CAST_SPELL', 'player_1', { cardId: 'fov', targets: ['rock'] }).state);
        expect(gone(s, 'player_2', 'rock')).toBe(true);
        expect(gone(s, 'player_2', 'ench')).toBe(false); // untargeted survivor
    });

    it('rejects a non-artifact/enchantment target, >2 targets, and duplicates', () => {
        const s = makeState({
            floating: { player_1: '11GG', player_2: '' },
            hand: { player_1: [mtgCard('fov', 'force_of_vigor')], player_2: [] },
            battlefield: { player_2: [art('rock', 'chromatic_star'), art('r2', 'aether_spellbomb'), art('r3', 'clue_token'), readyCreature('bear', 'grizzly_bears')] },
        });
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'fov', targets: ['bear'] }).error).toBeTruthy();           // creature
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'fov', targets: ['rock', 'r2', 'r3'] }).error).toBeTruthy(); // three
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'fov', targets: ['rock', 'rock'] }).error).toMatch(/duplicate/i);
    });

    it('empty target list is rejected (needs at least one target)', () => {
        const s = makeState({
            floating: { player_1: '11GG', player_2: '' },
            hand: { player_1: [mtgCard('fov', 'force_of_vigor')], player_2: [] },
            battlefield: { player_2: [art('rock', 'chromatic_star')] },
        });
        expect(act(s, 'CAST_SPELL', 'player_1', { cardId: 'fov', targets: [] }).error).toBeTruthy();
    });
});
