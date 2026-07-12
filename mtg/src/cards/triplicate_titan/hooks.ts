/** Bespoke hooks for triplicate_titan — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { mintCreatureTokens } from '../../utils.js';

export const handleDeath: NonNullable<MtgCardDef['handleDeath']> = (state, instance) => {
                const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, instance.id)?.playerId ?? (instance.owner as string | undefined);
                if (!controller) return [];
                // Different templates → distinct ids (the token id carries the
                // template), so three sibling mints don't collide.
                return [
                    ...mintCreatureTokens(state, 'golem_flying_token', controller, 1),
                    ...mintCreatureTokens(state, 'golem_vigilance_token', controller, 1),
                    ...mintCreatureTokens(state, 'golem_trample_token', controller, 1),
                ];
            };
