import { findEntity } from '../../../../engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { expireSourceNotOnBattlefield, impulseExile, isCreatureNow, registerModifier } from '../../utils.js';

export const headliner_scarlett = {
            id: 'headliner_scarlett', name: 'Headliner Scarlett', types: ['creature'], manaCost: '3R',
            text: 'Haste\nWhen Headliner Scarlett enters, creatures target player controls can\'t block this turn.\nAt the beginning of your upkeep, exile the top card of your library face down. You may look at and play that card this turn.',
            supertypes: ['Legendary'], subtypes: ['Human', 'Warlock'], power: 3, toughness: 3, haste: true,
            triggers: {
                stagefright: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action) => {
                        if (action.payload?.entityId !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        // "target player" — in 2p the meaningful target is the
                        // opponent (you'd never lock your own blockers). Auto-
                        // resolved like the other 2p "target opponent" ETBs (Grief,
                        // Archon). The set of affected creatures locks in now
                        // (CR 611.2c) — later arrivals can still block.
                        const target = state.players.find(p => p !== controller);
                        if (!target) return [];
                        return (state.fields.battlefield[target] || [])
                            .filter(c => isCreatureNow(state, c))
                            .flatMap(c => registerModifier(state, { key: 'no_block', sourceTemplateId: 'headliner_scarlett', sourceInstanceId: c.id, targetId: c.id }));
                    },
                },
                showtime: {
                    on: 'UPKEEP_BEGAN',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller || action.payload?.playerId !== controller) return [];
                        const top = (state.fields.deck[controller] || [])[0];
                        return top ? impulseExile(state, top.id, controller) : [];
                    },
                },
            },
            modifiers: {
                no_block: { grantKeywords: ['cantBlock'], untilEndOfTurn: true },
            },
        } satisfies MtgCardDef;
