import { MtgCardDef } from '../../types.js';
import { transformTo } from '../../utils.js';

export const jennifer_walters = {
            id: 'jennifer_walters', name: 'Jennifer Walters', types: ['creature'], manaCost: '1W',
            text: "Your opponents can't cast spells during your turn. {3}{G}{W}{W}: Transform Jennifer Walters. Activate only as a sorcery. // The Sensational She-Hulk.",
            supertypes: ['Legendary'], subtypes: ['Human', 'Advisor', 'Hero'], power: 2, toughness: 3,
            prohibitCast: (state, casterId, _card) => {
                const owner = state.players.find(p =>
                    (state.fields.battlefield[p] || []).some(c =>
                        c.entityId === 'jennifer_walters' || c.entityId === 'sensational_she_hulk'));
                if (!owner || casterId === owner) return null;
                return state.turnState.activePlayerId === owner
                    ? "Jennifer Walters: opponents can't cast spells during her controller's turn." : null;
            },
            abilities: {
                hulk_out: {
                    name: 'Jennifer Walters: transform', manaCost: '3GWW', sorceryOnly: true,
                    resolveEffect: (state, instance, _c, _targets) =>
                        transformTo(state, instance.counters!.source as string, 'sensational_she_hulk'),
                },
            },
        } satisfies MtgCardDef;
