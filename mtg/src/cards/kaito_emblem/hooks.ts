/** Bespoke hooks for kaito_emblem — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { currentSubtypes } from '../../utils.js';

export const modifiers: NonNullable<MtgCardDef['modifiers']> = {
                ninja_anthem: {
                    aura: true, layer: '7c',
                    calculatePower: (base) => base + 1,
                    calculateToughness: (base) => base + 1,
                    matchTarget: (state, source, target) => {
                        const ctrl = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, source.id)?.playerId;
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, target.id);
                        if (!ctrl || !loc || loc.fieldName !== 'battlefield' || loc.playerId !== ctrl) return false;
                        // EFFECTIVE subtypes: currentSubtypes is reentrancy-guarded
                        // (typeFoldInProgress), so reading the LIVE Ninja subtype here
                        // is safe — a reentrant fold of the same permanent returns its
                        // printed base. This lets Kaito, animated into a Ninja by his
                        // own CDA, be buffed by his own emblem (self-pump), and buffs
                        // any granted-Ninja, not just printed ones (Fallen Shinobi).
                        return currentSubtypes(state, loc.entity as MtgCardInstance).includes('Ninja');
                    },
                },
            };
