// Per-card oracle test, co-located with the card def. Reanimate: "Put target
// creature card from A graveyard onto the battlefield under your control.
// You lose life equal to that card's mana value." — {B} sorcery.
import { MState, makeState, mtgCard, act, drainStack } from '../../tests/harness.js';

describe('Reanimate', () => {
    it('puts a creature from ANY graveyard (including the opponent\'s) onto the battlefield under the caster\'s control, at a life cost equal to its mana value', () => {
        let s = makeState({
            floating: { player_1: 'B', player_2: '' },
            hand: { player_1: [mtgCard('rean', 'reanimate')], player_2: [] },
            // grizzly_bears is a 2-mana creature (mana value 2) sitting in the OPPONENT's graveyard.
            graveyard: { player_1: [], player_2: [mtgCard('bear', 'grizzly_bears')] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'rean', targets: ['bear'] });
        expect(cast.error).toBeUndefined();
        s = cast.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves
        s = drainStack(s);

        expect(s.fields.graveyard.player_2!.some(c => c.id === 'bear')).toBe(false);
        const bear = s.fields.battlefield.player_1!.find(c => c.id === 'bear');
        expect(bear).toBeDefined(); // under the CASTER's control, not the original owner's
        expect(s.counters.health.player_1).toBe(18); // 20 - mana value 2
    });

    it('rejects a non-creature card target (e.g. a land or sorcery in a graveyard)', () => {
        const s = makeState({
            floating: { player_1: 'B', player_2: '' },
            hand: { player_1: [mtgCard('rean', 'reanimate')], player_2: [] },
            graveyard: { player_1: [mtgCard('isl', 'island')], player_2: [] },
        });
        const cast = act(s, 'CAST_SPELL', 'player_1', { cardId: 'rean', targets: ['isl'] });
        expect(cast.error).toBeDefined();
        expect(cast.error).toContain('not a creature');
    });
});
