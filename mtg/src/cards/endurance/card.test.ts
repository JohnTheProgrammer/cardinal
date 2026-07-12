// Per-card oracle test for Endurance — flash/reach, the ETB "up to one target
// player bottoms their graveyard" choice, and evoke (enters then sacrifices).
import { MState, mtgCard, makeState, act, drainStack, MtgCardInstance } from '../../tests/harness.js';

const resolve = (s: MState) => act(act(s, 'EXCHANGE_PRIORITY', 'player_1').state, 'EXCHANGE_PRIORITY', 'player_2').state;
const answerBottom = (player: string | null) => (s: MState, pc: MtgCardInstance) =>
    pc.entityId === 'endurance_bottom' ? act(s, 'SUBMIT_CHOICE', 'player_1', { answer: { player } }).state : null;

describe('Endurance', () => {
    it('flash: it can be cast at instant speed on the opponent\'s turn', () => {
        let s = makeState({
            activePlayerId: 'player_2', priority: 'player_1',
            floating: { player_1: 'GGG', player_2: '' },
            hand: { player_1: [mtgCard('end', 'endurance')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'end' });
        expect(cast.error).toBeUndefined();
        expect(cast.state.fields.stack.some(c => c.id === 'end')).toBe(true);
    });

    it('ETB (hard-cast): the chosen player puts their whole graveyard on the bottom of their library', () => {
        let s = makeState({
            floating: { player_1: 'GGG', player_2: '' },
            hand: { player_1: [mtgCard('end', 'endurance')], player_2: [] },
            graveyard: { player_2: [mtgCard('g1', 'lightning_bolt'), mtgCard('g2', 'shock')], player_1: [] },
            deck: { player_2: [mtgCard('lib', 'mountain')], player_1: [] },
        });
        s = resolve(act(s, 'CAST_SPELL', 'player_1', { cardId: 'end' }).state);
        s = drainStack(s, answerBottom('player_2'));
        expect(s.fields.graveyard.player_2 ?? []).toHaveLength(0);
        expect(s.fields.deck.player_2!.map(c => c.id).sort()).toEqual(['g1', 'g2', 'lib']);
        // Hard-cast (no evoke) → Endurance stays on the battlefield.
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'end')).toBe(true);
    });

    it('DECLINE ("up to one target player"): { player: null } bottoms nothing', () => {
        let s = makeState({
            floating: { player_1: 'GGG', player_2: '' },
            hand: { player_1: [mtgCard('end', 'endurance')], player_2: [] },
            graveyard: { player_2: [mtgCard('g1', 'lightning_bolt')], player_1: [] },
        });
        s = resolve(act(s, 'CAST_SPELL', 'player_1', { cardId: 'end' }).state);
        s = drainStack(s, answerBottom(null));
        expect(s.fields.graveyard.player_2!.map(c => c.id)).toEqual(['g1']); // untouched
    });

    it('EMPTY UNIVERSE: choosing a player with an empty graveyard is a legal no-op', () => {
        let s = makeState({
            floating: { player_1: 'GGG', player_2: '' },
            hand: { player_1: [mtgCard('end', 'endurance')], player_2: [] },
            graveyard: { player_1: [], player_2: [] },
        });
        s = resolve(act(s, 'CAST_SPELL', 'player_1', { cardId: 'end' }).state);
        const before = s.fields.deck.player_1!.length;
        s = drainStack(s, answerBottom('player_1'));
        expect(s.fields.deck.player_1!).toHaveLength(before);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'end')).toBe(true);
    });

    it('BATCHED: evoke fires TWO entry triggers off one PERMANENT_ENTERED — bottom happens AND it is sacrificed', () => {
        let s = makeState({
            hand: { player_1: [mtgCard('end', 'endurance'), mtgCard('pitch', 'llanowar_elves')], player_2: [] },
            graveyard: { player_2: [mtgCard('g1', 'lightning_bolt'), mtgCard('g2', 'shock')], player_1: [] },
            deck: { player_2: [mtgCard('lib', 'mountain')], player_1: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'end', method: 'evoke', payment: { exileFromHand: ['pitch'] } });
        expect(cast.error).toBeUndefined();
        expect(cast.state.fields.exile.player_1!.map(c => c.id)).toEqual(['pitch']); // green card pitched
        s = resolve(cast.state);
        s = drainStack(s, answerBottom('player_2'));
        expect(s.fields.graveyard.player_2 ?? []).toHaveLength(0);              // ETB bottom fired
        expect(s.fields.deck.player_2!.map(c => c.id).sort()).toEqual(['g1', 'g2', 'lib']);
        expect(s.fields.graveyard.player_1!.map(c => c.id)).toContain('end');   // evoke sacrifice fired
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'end')).toBe(false);
    });
});
