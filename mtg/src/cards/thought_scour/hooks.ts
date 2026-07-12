/** Bespoke hooks for thought_scour — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { MtgCardDef } from '../../types.js';
import { moveEntity } from '../../writes.js';

export const validateTargets: NonNullable<MtgCardDef['validateTargets']> = (state, targets) =>
                targets.length === 1 && state.players.includes(targets[0]!) ? true : 'Requires one target player.';

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, instance, controllerId, targets) => [
                ...(state.fields.deck[targets[0]!] || []).slice(0, 2).map(c =>
                    moveEntity({ entityId: c.id, toField: 'graveyard', toPlayerId: targets[0]! })),
                { type: 'DRAW_CARD', payload: { playerId: controllerId } },
            ];
