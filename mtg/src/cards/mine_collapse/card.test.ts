// Per-card oracle test, co-located with the card def. Shared driver helpers
// come from the MTG test harness; see src/dsls/mtg/tests/harness.ts.
import { MState, mtgCard, makeState, readyCreature, act } from '../../tests/harness.js';

describe('Mine Collapse', () => {
    const resolve = (s: MState) => {
        let t = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        return act(t, 'EXCHANGE_PRIORITY', 'player_2').state;
    };

    it('normal cast: pays {3}{R} and deals 5 damage to a creature, killing it', () => {
        let s: MState = makeState({
            floating: { player_1: '111R', player_2: '' },
            hand: { player_1: [mtgCard('mc', 'mine_collapse')], player_2: [] },
            battlefield: { player_2: [readyCreature('v', 'grizzly_bears')] }, // 2/2, dies to 5
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'mc', targets: ['v'] });
        expect(cast.error).toBeUndefined();
        expect(cast.state.counters.floating_mana.player_1).toBe('');
        s = resolve(cast.state);
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'v')).toBe(true);
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'v')).toBe(false);
    });

    it("alternate cost: on the caster's turn, sacrificing a Mountain pays for it instead of mana", () => {
        let s: MState = makeState({
            floating: { player_1: '', player_2: '' },
            activePlayerId: 'player_1', priority: 'player_1',
            hand: { player_1: [mtgCard('mc', 'mine_collapse')], player_2: [] },
            battlefield: {
                player_1: [{ ...mtgCard('mtn', 'mountain'), counters: { tapped: false } }],
                player_2: [readyCreature('v', 'grizzly_bears')],
            },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'mc', method: 'cave_in', targets: ['v'], payment: { sacrifice: ['mtn'] } });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'mtn')).toBe(true); // Mountain sacrificed
        expect(s.counters.floating_mana.player_1).toBe(''); // no mana spent
        s = resolve(s);
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'v')).toBe(true);
    });

    it("alternate cost is unavailable off the caster's turn", () => {
        const s: MState = makeState({
            floating: { player_1: '', player_2: '' },
            activePlayerId: 'player_2', priority: 'player_1', // p1 has priority on p2's turn (e.g. instant window)
            hand: { player_1: [mtgCard('mc', 'mine_collapse')], player_2: [] },
            battlefield: {
                player_1: [{ ...mtgCard('mtn', 'mountain'), counters: { tapped: false } }],
                player_2: [readyCreature('v', 'grizzly_bears')],
            },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'mc', method: 'cave_in', targets: ['v'], payment: { sacrifice: ['mtn'] } });
        expect(cast.error).toBeDefined();
        expect(cast.error).toMatch(/only available on your turn/);
    });

    it('deals damage (not destroy) — an indestructible creature at exactly 2 toughness survives', () => {
        let s: MState = makeState({
            floating: { player_1: '111R', player_2: '' },
            hand: { player_1: [mtgCard('mc', 'mine_collapse')], player_2: [] },
            battlefield: { player_2: [{ ...readyCreature('v', 'grizzly_bears'), counters: { tapped: false, summoningSickness: false, damage: 0, indestructibleCounter: true } }] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'mc', targets: ['v'] });
        expect(cast.error).toBeUndefined();
        s = resolve(cast.state);
        // 5 damage marked, but indestructible blocks the death SBA (CR 704.5g).
        expect(s.fields.battlefield.player_2!.find(c => c.id === 'v')?.counters?.damage).toBe(5);
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'v')).toBe(true);
        expect(s.fields.graveyard.player_2!.some(c => c.id === 'v')).toBe(false);
    });

    it('can target a planeswalker, reducing its loyalty by 5', () => {
        let s: MState = makeState({
            floating: { player_1: '111R', player_2: '' },
            hand: { player_1: [mtgCard('mc', 'mine_collapse')], player_2: [] },
            battlefield: { player_2: [{ ...mtgCard('pw', 'dack_fayden'), counters: { loyalty: 6 } }] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'mc', targets: ['pw'] });
        expect(cast.error).toBeUndefined();
        s = resolve(cast.state);
        expect(s.fields.battlefield.player_2!.find(c => c.id === 'pw')?.counters?.loyalty).toBe(1);
    });
});
