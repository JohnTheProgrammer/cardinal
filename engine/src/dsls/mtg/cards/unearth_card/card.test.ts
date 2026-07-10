// Per-card oracle test, co-located with the card def.
// Oracle: "Return target creature card with mana value 3 or less from your
// graveyard to the battlefield. Cycling {2}"
import { makeState, mtgCard, act, MtgCardInstance } from '../../tests/harness.js';

describe('Unearth — return a cheap creature from the graveyard to the battlefield', () => {
    it('returns a valid MV<=3 creature from the graveyard to the battlefield', () => {
        let s = makeState({
            floating: { player_1: 'B', player_2: '' },
            graveyard: { player_1: [mtgCard('bear', 'grizzly_bears')], player_2: [] }, // MV 2
            hand: { player_1: [mtgCard('un', 'unearth_card')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'un', targets: ['bear'] });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'bear')).toBe(true);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'bear')).toBe(false);
        const bear = s.fields.battlefield.player_1!.find(c => c.id === 'bear')!;
        expect(bear.counters?.tapped).toBeFalsy(); // enters untapped, under caster's control
    });

    it('rejects targeting a creature card with mana value greater than 3 (cast-time)', () => {
        const s = makeState({
            floating: { player_1: 'B', player_2: '' },
            graveyard: { player_1: [mtgCard('gris', 'griselbrand')], player_2: [] }, // MV 8
            hand: { player_1: [mtgCard('un', 'unearth_card')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'un', targets: ['gris'] });
        expect(cast.error).toBeDefined();
        expect(cast.error).toContain('mana value');
    });

    it('rejects targeting a noncreature card (cast-time)', () => {
        const s = makeState({
            floating: { player_1: 'B', player_2: '' },
            graveyard: { player_1: [mtgCard('bolt', 'lightning_bolt')], player_2: [] }, // instant, not a creature
            hand: { player_1: [mtgCard('un', 'unearth_card')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'un', targets: ['bolt'] });
        expect(cast.error).toBeDefined();
        expect(cast.error).toContain('not a creature');
    });

    it('fizzles (no effect) if the target becomes illegal before resolution', () => {
        // Directly seed the stack with Unearth already targeting an MV-8
        // creature — mirrors what would happen if the target's mana value
        // changed (or a legal target left the graveyard) between cast and
        // resolution; validateTargets is re-run at RESOLVE_TOP_OF_STACK.
        let s = makeState({
            graveyard: { player_1: [mtgCard('gris', 'griselbrand')], player_2: [] },
            stack: [{ ...mtgCard('un', 'unearth_card'), counters: { controller: 'player_1', targets: 'gris' } } as MtgCardInstance],
        });
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        const resolve = act(s, 'EXCHANGE_PRIORITY', 'player_2'); // both pass -> resolves
        expect(resolve.error).toBeUndefined();
        s = resolve.state;
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'gris')).toBe(false); // fizzled, no entry
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'gris')).toBe(true); // stays in graveyard
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'un')).toBe(true); // spell itself goes to graveyard
    });

    it('cycling {2}: discards itself and draws a card', () => {
        let s = makeState({
            floating: { player_1: 'CC', player_2: '' },
            deck: { player_1: [mtgCard('d1', 'island')], player_2: [] },
            hand: { player_1: [mtgCard('un', 'unearth_card')], player_2: [] },
        });
        const cycle = act(s, 'CYCLE_CARD', 'player_1', { cardId: 'un' });
        expect(cycle.error).toBeUndefined();
        s = cycle.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state;
        expect(s.fields.hand.player_1!.map((c: MtgCardInstance) => c.id)).toEqual(['d1']);
        expect(s.fields.graveyard.player_1!.map((c: MtgCardInstance) => c.id)).toEqual(['un']);
    });
});
