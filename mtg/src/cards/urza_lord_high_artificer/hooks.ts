/** Bespoke hooks for urza_lord_high_artificer — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, shuffleField as shuffleFieldAction } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { expireSourceNotOnBattlefield, mintCreatureTokens } from '../../utils.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                etb_construct: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        return mintCreatureTokens(state, 'urza_construct_token', controller, 1, { uniq: index });
                    },
                },
            };

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                gamble: {
                    name: 'Urza {5}: shuffle, exile top, play it free this turn',
                    manaCost: '5',
                    resolveEffect: (_state, _instance, controllerId, _targets) => [
                        shuffleFieldAction({ field: 'deck', playerId: controllerId }),
                        { type: 'IMPULSE_TOP_OF_LIBRARY', payload: { playerId: controllerId, free: true } } as GameAction,
                    ],
                },
            };
