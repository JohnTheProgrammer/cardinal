/** Bespoke hooks for thoughtseize — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { revealEntity } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, choiceTemplateId } from '../../types.js';
import { postChoice } from '../../utils.js';
import { modifyCounter } from '../../writes.js';

export const validateTargets: NonNullable<MtgCardDef['validateTargets']> = (state, targets) =>
                targets.length === 1 && state.players.includes(targets[0]!) ? true : 'Requires one target player.';

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, instance, controllerId, targets) => [
                ...(state.fields.hand[targets[0]!] || []).map(c => revealEntity({ entityIds: [c.id], toPlayers: [controllerId] })),
                ...postChoice(state, choiceTemplateId('duress', 'pick'), controllerId, { victim: targets[0]!, filter: 'nonland' }, instance.id),
                modifyCounter({ counterId: 'health', playerId: controllerId, operation: 'add', value: -2 }),
            ];
