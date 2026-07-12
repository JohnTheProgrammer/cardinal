// Per-card oracle test, co-located with the card def. Recurring Nightmare:
// "Sacrifice a creature, Return this enchantment to its owner's hand: Return
// target creature card from your graveyard to the battlefield. Activate only
// as a sorcery." — {2}{B} enchantment, no mana cost to activate.
import { MState, makeState, mtgCard, readyCreature, act } from '../../tests/harness.js';
import { MtgCardInstance } from '../../types.js';

describe('Recurring Nightmare', () => {
    const enchantment = (id: string, entityId: string) => ({ ...mtgCard(id, entityId), counters: {} }) as MtgCardInstance;

    it('sacrifices a creature you control (through the real death path) and bounces itself to hand to reanimate a graveyard creature', () => {
        let s = makeState({
            battlefield: {
                player_1: [enchantment('rn', 'recurring_nightmare'), readyCreature('fodder', 'grizzly_bears')],
                player_2: [],
            },
            graveyard: { player_1: [mtgCard('bear2', 'grizzly_bears')], player_2: [] },
        });
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', {
            sourceId: 'rn', abilityKey: 'nightmare', targets: ['bear2'], payment: { sacrifice: ['fodder'] },
        });
        expect(r.error).toBeUndefined();
        s = r.state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_1').state;
        s = act(s, 'EXCHANGE_PRIORITY', 'player_2').state; // resolves

        // The sacrificed creature actually died (routed through CREATURE_DIED, not a raw move).
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'fodder')).toBe(false);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'fodder')).toBe(true);
        // Recurring Nightmare itself bounced to hand (the cost, not the effect).
        expect(s.fields.hand.player_1!.some(c => c.id === 'rn')).toBe(true);
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'rn')).toBe(false);
        // The targeted graveyard creature is back on the battlefield.
        expect(s.fields.battlefield.player_1!.some(c => c.id === 'bear2')).toBe(true);
        expect(s.fields.graveyard.player_1!.some(c => c.id === 'bear2')).toBe(false);
    });

    it('is sorcery-speed only: cannot activate on the opponent\'s turn', () => {
        const s = makeState({
            activePlayerId: 'player_2', priority: 'player_1',
            battlefield: {
                player_1: [enchantment('rn', 'recurring_nightmare'), readyCreature('fodder', 'grizzly_bears')],
                player_2: [],
            },
            graveyard: { player_1: [mtgCard('bear2', 'grizzly_bears')], player_2: [] },
        });
        const r = act(s, 'ACTIVATE_ABILITY', 'player_1', {
            sourceId: 'rn', abilityKey: 'nightmare', targets: ['bear2'], payment: { sacrifice: ['fodder'] },
        });
        expect(r.error).toBeDefined();
        expect(r.error).toContain('own turn');
    });
});
