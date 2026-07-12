/** Bespoke hooks for hexing_squelcher — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { isCreatureNow } from '../../utils.js';

export const modifiers: NonNullable<MtgCardDef['modifiers']> = {
                team_ward: {
                    aura: true, grantWardLife: 2,
                    matchTarget: (state, source, target) => {
                        if (target.id === source.id) return false;
                        const ctrl = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, source.id)?.playerId;
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, target.id);
                        if (!ctrl || !loc || loc.fieldName !== 'battlefield' || loc.playerId !== ctrl) return false;
                        // EFFECTIVE types — isCreatureNow is reentrancy-guarded, so an
                        // animated creature-land you control also gains the ward.
                        return isCreatureNow(state, loc.entity as MtgCardInstance);
                    },
                },
            };
