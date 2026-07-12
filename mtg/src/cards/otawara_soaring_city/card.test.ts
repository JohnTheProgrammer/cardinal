// Per-card oracle test: Otawara, Soaring City — {T}: Add {U}. Channel —
// {3}{U}, Discard: bounce target artifact/creature/enchantment/planeswalker;
// costs {1} less per legendary creature you control (generic only).
import { makeState, mtgCard, readyCreature, act } from '../../tests/harness.js';

describe('Otawara, Soaring City', () => {
    it('Channel target legality: artifact/creature/enchantment/planeswalker only — not a land or a player', () => {
        const s = makeState({
            floating: { player_1: '111U', player_2: '' },
            hand: { player_1: [mtgCard('ot', 'otawara_soaring_city')] },
            battlefield: { player_2: [readyCreature('isl', 'island')] },
        });
        expect(act(s, 'CHANNEL_CARD', 'player_1', { cardId: 'ot', targets: ['isl'] }).error).toBeDefined();
        expect(act(s, 'CHANNEL_CARD', 'player_1', { cardId: 'ot', targets: ['player_2'] }).error).toBeDefined();
    });

    it('taps for {U} as a land', () => {
        let s = makeState({ battlefield: { player_1: [readyCreature('ot', 'otawara_soaring_city')], player_2: [] } });
        const res = act(s, 'ACTIVATE_MANA_ABILITY', 'player_1', { cardId: 'ot' });
        expect(res.error).toBeUndefined();
        expect(res.state.counters.floating_mana.player_1).toBe('U');
    });

    it('channel is a hand-only action: once already a land on the battlefield, CHANNEL_CARD is illegal', () => {
        const s = makeState({
            floating: { player_1: '111U', player_2: '' },
            hand: { player_1: [], player_2: [] },
            battlefield: { player_1: [readyCreature('ot', 'otawara_soaring_city')], player_2: [readyCreature('bear', 'grizzly_bears')] },
        });
        const chan = act(s, 'CHANNEL_CARD', 'player_1', { cardId: 'ot', targets: ['bear'] });
        expect(chan.error).toBeDefined();
        expect(chan.error).toContain('hand');
    });

    it('channels from hand for {3}{U} to bounce a target permanent, discarding itself as the cost', () => {
        let s = makeState({
            floating: { player_1: '111U', player_2: '' }, // {3} generic (one '1' per unit) + the U pip
            hand: { player_1: [mtgCard('ot', 'otawara_soaring_city')] },
            battlefield: { player_1: [], player_2: [readyCreature('bear', 'grizzly_bears')] },
        });
        const res = act(s, 'CHANNEL_CARD', 'player_1', { cardId: 'ot', targets: ['bear'] });
        expect(res.error).toBeUndefined();
        s = res.state;
        // The card left the hand (discarded as the channel cost) — the land
        // itself never touches the battlefield.
        expect(s.fields.hand.player_1).toHaveLength(0);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'ot')).toBe(false);
        // The ability is a respondable stack object; resolve it.
        expect(s.fields.stack.length).toBeGreaterThan(0);
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves
        expect(s.fields.battlefield.player_2!.some(c => c.id === 'bear')).toBe(false);
        expect(s.fields.hand.player_2!.some(c => c.id === 'bear')).toBe(true);
    });

    it('costs {1} less to channel per legendary creature controlled (generic only, U pip never reduced)', () => {
        // Zero legendary creatures: {2}{U} (one short of {3}{U}) is NOT enough.
        const noLegend = makeState({
            floating: { player_1: '11U', player_2: '' },
            hand: { player_1: [mtgCard('ot', 'otawara_soaring_city')] },
            battlefield: { player_1: [readyCreature('bear1', 'grizzly_bears')], player_2: [readyCreature('bear2', 'grizzly_bears')] },
        });
        expect(act(noLegend, 'CHANNEL_CARD', 'player_1', { cardId: 'ot', targets: ['bear2'] }).error).toBeDefined();

        // One legendary creature controlled (Squee, Goblin Nabob) reduces the
        // cost by {1} generic — {2}{U} becomes legal.
        const withLegend = makeState({
            floating: { player_1: '11U', player_2: '' },
            hand: { player_1: [mtgCard('ot', 'otawara_soaring_city')] },
            battlefield: { player_1: [readyCreature('sq', 'squee_goblin_nabob')], player_2: [readyCreature('bear2', 'grizzly_bears')] },
        });
        const res = act(withLegend, 'CHANNEL_CARD', 'player_1', { cardId: 'ot', targets: ['bear2'] });
        expect(res.error).toBeUndefined();

        // The colored {U} pip is never reduced by the discount: even with a
        // legendary creature controlled, having only generic-source mana with
        // no U at all still fails.
        const noBlue = makeState({
            floating: { player_1: '11', player_2: '' },
            hand: { player_1: [mtgCard('ot', 'otawara_soaring_city')] },
            battlefield: { player_1: [readyCreature('sq', 'squee_goblin_nabob')], player_2: [readyCreature('bear2', 'grizzly_bears')] },
        });
        expect(act(noBlue, 'CHANNEL_CARD', 'player_1', { cardId: 'ot', targets: ['bear2'] }).error).toBeDefined();
    });
});
