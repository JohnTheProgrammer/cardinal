// Per-card oracle test for Harvester of Misery. Menace; ETB gives OTHER
// creatures (both players') -2/-2 until end of turn; and a channel ability
// ({1}{B}, discard this card) gives one target creature -2/-2. Casting/channel
// go through the real dispatch paths so the printed ETB registers.
import { MState, mtgCard, makeState, readyCreature, act, drainStack, passUntil, calculatePower, calculateToughness, mtgDsl } from '../../tests/harness.js';

describe('Harvester of Misery', () => {
    it('has menace (printed)', () => {
        expect(mtgDsl.cards!.harvester_of_misery!.menace).toBe(true);
    });

    // BATCHED: one ETB registers -2/-2 on EVERY other creature in one settle
    // pass; the two 0/0 creatures die together in one SBA batch, the big one
    // survives shrunk, and the Harvester itself is untouched.
    it('ETB shrinks every other creature -2/-2; 2/2s die together, the Harvester is spared', () => {
        let s = makeState({
            floating: { player_1: 'BBBBB', player_2: '' },
            hand: { player_1: [mtgCard('harv', 'harvester_of_misery')], player_2: [] },
            battlefield: {
                player_1: [readyCreature('mine', 'grizzly_bears')],           // 2/2 → dies
                player_2: [readyCreature('foe1', 'grizzly_bears'),            // 2/2 → dies
                           readyCreature('big', 'guardian_scalelord')],       // 3/4 → 1/2 survives
            },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'harv' });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = drainStack(act(s, 'EXCHANGE_PRIORITY', 'player_2').state); // resolves + ETB trigger fires

        expect(s.fields.battlefield.player_1!.some(c => c.id === 'mine')).toBe(false);  // 0/0 died
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'foe1')).toBe(false);  // 0/0 died
        const big = s.fields.battlefield.player_2!.find(c => c.id === 'big')!;
        expect(calculatePower(s, big)).toBe(1);
        expect(calculateToughness(s, big)).toBe(2);
        const harv = s.fields.battlefield.player_1!.find(c => c.id === 'harv')!;
        expect(calculatePower(s, harv)).toBe(5); // "OTHER creatures" — not itself
        expect(calculateToughness(s, harv)).toBe(4);
    });

    it('the -2/-2 wears off at end of turn (until end of turn)', () => {
        let s = makeState({
            floating: { player_1: 'BBBBB', player_2: '' },
            hand: { player_1: [mtgCard('harv', 'harvester_of_misery')], player_2: [] },
            deck: { player_1: [mtgCard('pd1', 'island'), mtgCard('pd2', 'island')],
                    player_2: [mtgCard('qd1', 'mountain'), mtgCard('qd2', 'mountain')] },
            battlefield: { player_1: [], player_2: [readyCreature('big', 'guardian_scalelord')] },
        });
        s = act(s, 'CAST_SPELL', 'player_1', { cardId: 'harv' }).state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = drainStack(act(s, 'EXCHANGE_PRIORITY', 'player_2').state);
        expect(calculateToughness(s, s.fields.battlefield.player_2!.find(c => c.id === 'big')!)).toBe(2); // shrunk now
        // Cross into the opponent's turn — the until-end-of-turn shrink expires.
        s = passUntil(s, 'main1', 'player_2');
        expect(calculateToughness(s, s.fields.battlefield.player_2!.find(c => c.id === 'big')!)).toBe(4); // back to 3/4
    });

    it('channel: {1}{B}, discard this card gives one target creature -2/-2', () => {
        let s = makeState({
            floating: { player_1: 'BBB', player_2: '' },
            hand: { player_1: [mtgCard('harv', 'harvester_of_misery')], player_2: [] },
            battlefield: { player_1: [], player_2: [readyCreature('foe', 'grizzly_bears')] },
        });
        const ch = act(s, 'CHANNEL_CARD', 'player_1', { cardId: 'harv', targets: ['foe'] });
        expect(ch.error).toBeUndefined();
        s = ch.state;
        expect(s.fields.graveyard.player_1!.map(c => c.id)).toEqual(['harv']); // discard is the cost
        expect(s.fields.stack).toHaveLength(1); // respondable
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = drainStack(act(s, 'EXCHANGE_PRIORITY', 'player_2').state);
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'foe')).toBe(false); // 2/2 → 0/0 dies
    });

    it('channel requires a target creature', () => {
        const s = makeState({
            floating: { player_1: 'BBB', player_2: '' },
            hand: { player_1: [mtgCard('harv', 'harvester_of_misery')], player_2: [] },
            battlefield: { player_1: [], player_2: [] },
        });
        expect(act(s, 'CHANNEL_CARD', 'player_1', { cardId: 'harv', targets: [] }).error).toBeDefined();
    });
});
