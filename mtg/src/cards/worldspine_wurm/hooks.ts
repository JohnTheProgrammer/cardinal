/** Bespoke hooks for worldspine_wurm — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { mintCreatureTokens } from '../../utils.js';

export const handleDeath: NonNullable<MtgCardDef['handleDeath']> = (state, instance) => {
                const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, instance.id)?.playerId
                    ?? (instance.owner as string | undefined);
                return controller ? mintCreatureTokens(state, 'wurm_token', controller, 3) : [];
            };
