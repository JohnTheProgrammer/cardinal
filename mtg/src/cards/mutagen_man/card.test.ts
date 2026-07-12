// Per-card oracle test: Mutagen Man, Living Ooze — "When Mutagen Man enters,
// create X Mutagen tokens" (X from the announced cost), plus the scoped cost
// reduction ("Activated abilities of artifact TOKENS you control cost {1}
// less") — verified against a NON-token artifact to prove the scoping is real.
import { MState, makeState, mtgCard, readyCreature, act, drainStack, calculatePower, hasKeyword } from '../../tests/harness.js';

describe('Mutagen Man, Living Ooze', () => {
    it('creates X Mutagen tokens on entry (X = the announced X) and has Trample', () => {
        let s = makeState({ floating: { player_1: 'GGGG' }, hand: { player_1: [mtgCard('mm', 'mutagen_man')] } });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'mm', x: 2 });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves onto the battlefield
        const mm = s.fields.battlefield.player_1!.find(c => c.entityId === 'mutagen_man')!;
        expect(mm).toBeDefined();
        expect(hasKeyword(s, mm, 'trample')).toBe(true);
        const tokens = s.fields.battlefield.player_1!.filter(c => c.entityId === 'mutagen_token');
        expect(tokens).toHaveLength(2);
    });

    it('X=0 creates zero Mutagen tokens (no counters-on-nothing edge case)', () => {
        let s = makeState({ floating: { player_1: 'GG' }, hand: { player_1: [mtgCard('mm', 'mutagen_man')] } });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'mm', x: 0 });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.battlefield.player_1!.some(c => c.entityId === 'mutagen_man')).toBe(true);
        expect(s.fields.battlefield.player_1!.filter(c => c.entityId === 'mutagen_token')).toHaveLength(0);
    });

    it("reduces an artifact TOKEN's activation cost by {1}, but not a non-token artifact's", () => {
        let s = makeState({
            floating: { player_1: '', player_2: '' },
            battlefield: {
                player_1: [
                    readyCreature('mm', 'mutagen_man'),
                    { ...readyCreature('tok', 'mutagen_token'), isToken: true },
                    readyCreature('bear', 'grizzly_bears'),
                    readyCreature('rock', 'mind_stone'), // non-token artifact — cost stays full
                ],
            },
        });
        // The token's {1},{T},Sacrifice ability should now cost {0} generic
        // (floor unset — Mutagen Man drops a {1} token ability all the way).
        const tokenActivate = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'tok', abilityKey: 'infuse', targets: ['bear'] });
        expect(tokenActivate.error).toBeUndefined(); // no floating mana needed — cost reduced to {0}
        s = tokenActivate.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(calculatePower(s, s.fields.battlefield.player_1!.find(c => c.id === 'bear')!)).toBe(3); // +1/+1 counter landed
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'tok')).toBe(false); // sacrificed

        // Mind Stone (non-token artifact) is NOT in scope — its {1} draw
        // ability still costs {1}, which fails to pay with zero floating mana.
        const nonTokenActivate = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'rock', abilityKey: 'crack' });
        expect(nonTokenActivate.error).toBeTruthy();
    });
});
