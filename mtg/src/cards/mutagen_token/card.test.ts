// Per-card oracle test for the Mutagen token. Oracle (Scryfall, source: token):
//   "{1}, {T}, Sacrifice this token: Put a +1/+1 counter on target creature.
//    Activate only as a sorcery."
// Minted by Michelangelo, Weirdness to 11's ETB ("create a Mutagen token") and
// Mutagen Man, Living Ooze's ETB ("create X Mutagen tokens") — verified here
// via a real cast of Michelangelo (cheap, {1}{G}).
import { MState, mtgCard, makeState, readyCreature, act, drainStack, currentTypes, MtgCardInstance } from '../../tests/harness.js';

describe('Mutagen token — sac for a +1/+1 counter, sorcery-speed only', () => {
    it('is minted as a non-creature Artifact token by Michelangelo\'s ETB', () => {
        let s = makeState({
            floating: { player_1: '1G', player_2: '' },
            hand: { player_1: [mtgCard('mike', 'michelangelo_weirdness_to_11')], player_2: [] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'mike' }).state;
        s = drainStack(s); // Michelangelo resolves, then its ETB trigger mints the Mutagen
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'mike')).toBe(true);
        const token = s.fields.battlefield.player_1!.find(c => c.entityId === 'mutagen_token') as MtgCardInstance | undefined;
        expect(token).toBeDefined();
        expect(token!.name).toBe('Mutagen');
        expect((token as unknown as { isToken?: boolean }).isToken).toBe(true);
        const types = currentTypes(s, token!);
        expect(types).toContain('artifact');
        expect(types).not.toContain('creature'); // it's an artifact token, not a creature token
    });

    it('{1}, {T}, sac: puts a +1/+1 counter on target creature, then the token is gone', () => {
        let s = makeState({
            floating: { player_1: 'C', player_2: '' },
            battlefield: {
                player_1: [{ ...mtgCard('mut', 'mutagen_token'), counters: { tapped: false } }, readyCreature('bear', 'hired_claw')],
                player_2: [],
            },
        });
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'mut', abilityKey: 'infuse', targets: ['bear'] });
        expect(res.error).toBeUndefined();
        s = res.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // ability resolves
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'mut')).toBe(false); // sacrificed
        const bear = s.fields.battlefield.player_1!.find(c => c.id === 'bear')!;
        expect(bear.counters?.plus1).toBe(1);
    });

    it('rejects activation with the stack non-empty (sorcery-speed only)', () => {
        let s = makeState({
            floating: { player_1: 'U', player_2: '' },
            hand: { player_1: [mtgCard('opt1', 'opt')], player_2: [] },
            deck: { player_1: [mtgCard('d1', 'island'), mtgCard('d2', 'island')], player_2: [] },
            battlefield: {
                player_1: [{ ...mtgCard('mut', 'mutagen_token'), counters: { tapped: false } }, readyCreature('bear', 'hired_claw')],
                player_2: [],
            },
        });
        // Put something on the stack (Opt) so the sorcery-speed gate trips.
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'opt1' }).state;
        expect(s.fields.stack.length).toBeGreaterThan(0);
        const res = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'mut', abilityKey: 'infuse', targets: ['bear'] });
        expect(res.error).toBeDefined();
        expect(res.error).toMatch(/stack (is )?empty/i);
    });
});
