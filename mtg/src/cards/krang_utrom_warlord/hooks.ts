/** Bespoke hooks for krang_utrom_warlord — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { currentTypes } from '../../utils.js';

export const modifiers: NonNullable<MtgCardDef['modifiers']> = {
                warlord: {
                    aura: true, grantKeywords: ['flying', 'trample', 'indestructible', 'haste'],
                    matchTarget: (state, source, target) => {
                        if (target.id === source.id) return false;
                        const ctrl = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, source.id)?.playerId;
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, target.id);
                        if (!ctrl || !loc || loc.fieldName !== 'battlefield' || loc.playerId !== ctrl) return false;
                        // EFFECTIVE types — currentTypes is reentrancy-guarded, so an
                        // animated artifact creature you control is covered too.
                        const t = currentTypes(state, loc.entity as MtgCardInstance);
                        return t.includes('artifact') && t.includes('creature');
                    },
                },
            };
