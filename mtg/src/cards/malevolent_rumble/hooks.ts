/** Bespoke hooks for malevolent_rumble — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { revealEntity } from '@cardinal/engine/engine/index.js';
import { MtgCardDef } from '../../types.js';
import { mintCreatureTokens, postChoice } from '../../utils.js';

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, instance, controllerId, _targets) => {
                const top = (state.fields.deck[controllerId] || []).slice(0, 4);
                return [
                    ...(top.length > 0 ? [
                        revealEntity({ field: 'deck', fieldPlayerId: controllerId, index: 0, amount: top.length, toPlayers: 'all' }),
                        ...postChoice(state, 'dig_bin', controllerId, { ids: top.map(c => c.id).join(','), filter: 'permanent', bonus: '' }, instance.id),
                    ] : []),
                    ...mintCreatureTokens(state, 'eldrazi_spawn_token', controllerId, 1),
                ];
            };
