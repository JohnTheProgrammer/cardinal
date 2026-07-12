// Per-card oracle test for Sandstorm Salvager.
//  ETB: create a 3/3 colorless Golem artifact creature token.
//  {2},{T}: Put a +1/+1 counter on EACH creature token you control; they gain
//           trample until end of turn.
import { MState, mtgCard, makeState, act, drainStack, hasKeyword, MtgCardInstance } from '../../tests/harness.js';

const ready = (id: string, entityId: string) =>
    ({ ...mtgCard(id, entityId), counters: { tapped: false, summoningSickness: false, damage: 0 } }) as MtgCardInstance;

describe('Sandstorm Salvager', () => {
    it('ETB (cast through the real path): creates a 3/3 Golem token', () => {
        let s = makeState({
            floating: { player_1: 'CCG', player_2: '' },
            hand: { player_1: [mtgCard('salv', 'sandstorm_salvager')], player_2: [] },
            battlefield: { player_1: [], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'salv' });
        expect(cast.error).toBeUndefined();
        s = act(cast.state, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // Salvager resolves → forge trigger on stack
        s = drainStack(s);
        expect(s.fields.battlefield.player_1!.filter(c => c.entityId === 'golem_3_3_token')).toHaveLength(1);
    });

    // BATCHED ETB: two Salvagers entering (each via a real cast) each mint their
    // own Golem — distinct token ids (forge folds the firing index into uniq).
    it('BATCHED: two Salvagers each mint a distinct Golem', () => {
        let s = makeState({
            floating: { player_1: 'CCGCCG', player_2: '' },
            hand: { player_1: [mtgCard('s1', 'sandstorm_salvager'), mtgCard('s2', 'sandstorm_salvager')], player_2: [] },
            battlefield: { player_1: [], player_2: [] },
        });
        for (const id of ['s1', 's2']) {
            s = act(s, 'CAST_SPELL', 'player_1', { cardId: id }).state;
            s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
            s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
            s = drainStack(s);
        }
        const golems = s.fields.battlefield.player_1!.filter(c => c.entityId === 'golem_3_3_token');
        expect(golems).toHaveLength(2);
        expect(new Set(golems.map(c => c.id)).size).toBe(2);
    });

    it('rally {2},{T}: +1/+1 on each creature TOKEN, trample; non-token creatures untouched', () => {
        let s = makeState({
            floating: { player_1: 'CC', player_2: '' },
            battlefield: { player_1: [
                ready('salv', 'sandstorm_salvager'),
                ready('g1', 'golem_3_3_token'),   // token creature
                ready('g2', 'golem_3_3_token'),   // token creature
                ready('bear', 'grizzly_bears'),   // NON-token creature
            ], player_2: [] },
        });
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'salv', abilityKey: 'rally' });
        expect(r.error).toBeUndefined();
        s = drainStack(r.state);
        const g1 = s.fields.battlefield.player_1!.find(c => c.id === 'g1')!;
        const g2 = s.fields.battlefield.player_1!.find(c => c.id === 'g2')!;
        const bear = s.fields.battlefield.player_1!.find(c => c.id === 'bear')!;
        // BATCHED counter-writer: both tokens get exactly one counter off one
        // resolution (same snapshot — never doubled, never skipped).
        expect(g1.counters!.plus1).toBe(1);
        expect(g2.counters!.plus1).toBe(1);
        expect(hasKeyword(s, g1, 'trample')).toBe(true);
        expect(hasKeyword(s, g2, 'trample')).toBe(true);
        // Non-token creature is not a "creature token" — untouched.
        expect(bear.counters?.plus1 ?? 0).toBe(0);
        expect(hasKeyword(s, bear, 'trample')).toBe(false);
    });

    it('empty universe — rally with no creature tokens is a clean no-op', () => {
        let s = makeState({
            floating: { player_1: 'CC', player_2: '' },
            battlefield: { player_1: [ready('salv', 'sandstorm_salvager'), ready('bear', 'grizzly_bears')], player_2: [] },
        });
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'salv', abilityKey: 'rally' });
        expect(r.error).toBeUndefined();
        s = drainStack(r.state);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'bear')!.counters?.plus1 ?? 0).toBe(0);
    });

    it('rally only buffs YOUR tokens, not an opponent\'s token', () => {
        let s = makeState({
            floating: { player_1: 'CC', player_2: '' },
            battlefield: { player_1: [ready('salv', 'sandstorm_salvager'), ready('mine', 'golem_3_3_token')],
                           player_2: [ready('theirs', 'golem_3_3_token')] },
        });
        s = drainStack(act(s, 'ACTIVATE_ABILITY', 'player_1', { sourceId: 'salv', abilityKey: 'rally' }).state);
        expect(s.fields.battlefield.player_1!.find(c => c.id === 'mine')!.counters!.plus1).toBe(1);
        expect(s.fields.battlefield.player_2!.find(c => c.id === 'theirs')!.counters?.plus1 ?? 0).toBe(0);
    });
});
