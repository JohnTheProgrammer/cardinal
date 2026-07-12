/** Bespoke hooks for nissa_emblem — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { currentTypes } from '../../utils.js';

export const modifiers: NonNullable<MtgCardDef['modifiers']> = {
                bedrock: {
                    aura: true,
                    matchTarget: (state, source, target) => {
                        if (!currentTypes(state, target).includes('land')) return false;
                        const owner = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, source.id)?.playerId;
                        const tc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, target.id)?.playerId;
                        return !!owner && tc === owner;
                    },
                    grantKeywords: ['indestructible'],
                },
            };
