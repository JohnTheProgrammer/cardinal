/** Bespoke hooks for haughty_djinn — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, getCardBehavior } from '@cardinal/engine/engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';

export const modifiers: NonNullable<MtgCardDef['modifiers']> = {
                power_cda: {
                    layer: '7a',
                    calculatePower: (_base, state, target) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, target.id)?.playerId;
                        if (!controller) return 0;
                        return (state.fields.graveyard[controller] || []).filter(c => {
                            const b = getCardBehavior(getMtgDsl(), c);
                            return b.types.includes('instant') || b.types.includes('sorcery');
                        }).length;
                    },
                },
                spell_discount: {
                    reduceCost: (state, card, casterId, effect) => {
                        const srcLoc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, effect.sourceInstanceId);
                        if (!srcLoc || srcLoc.fieldName !== 'battlefield' || srcLoc.playerId !== casterId) return 0;
                        const b = getCardBehavior(getMtgDsl(), card);
                        return (b.types.includes('instant') || b.types.includes('sorcery')) ? 1 : 0;
                    },
                },
            };
