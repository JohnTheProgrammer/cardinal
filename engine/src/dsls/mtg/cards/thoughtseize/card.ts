import { revealEntity } from '../../../../engine/index.js';
import { MtgCardDef, choiceTemplateId } from '../../types.js';
import { postChoice } from '../../utils.js';
import { modifyCounter } from '../../writes.js';

export const thoughtseize = {
            id: 'thoughtseize', name: 'Thoughtseize', types: ['sorcery'], manaCost: 'B',
            text: 'Target player reveals their hand. You choose a nonland card from it. That player discards that card. You lose 2 life.',
            validateTargets: (state, targets) =>
                targets.length === 1 && state.players.includes(targets[0]!) ? true : 'Requires one target player.',
            resolveEffect: (state, instance, controllerId, targets) => [
                ...(state.fields.hand[targets[0]!] || []).map(c => revealEntity({ entityIds: [c.id], toPlayers: [controllerId] })),
                ...postChoice(state, choiceTemplateId('duress', 'pick'), controllerId, { victim: targets[0]!, filter: 'nonland' }, instance.id),
                modifyCounter({ counterId: 'health', playerId: controllerId, operation: 'add', value: -2 }),
            ],
        } satisfies MtgCardDef;
