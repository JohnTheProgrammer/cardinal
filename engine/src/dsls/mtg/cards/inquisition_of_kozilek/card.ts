import { revealEntity } from '../../../../engine/index.js';
import { MtgCardDef, choiceTemplateId } from '../../types.js';
import { postChoice } from '../../utils.js';

export const inquisition_of_kozilek = {
            id: 'inquisition_of_kozilek', name: 'Inquisition of Kozilek', types: ['sorcery'], manaCost: 'B',
            text: 'Target player reveals their hand. You choose a nonland card from it with mana value 3 or less. That player discards that card.',
            validateTargets: (state, targets) =>
                targets.length === 1 && state.players.includes(targets[0]!) ? true : 'Requires one target player.',
            resolveEffect: (state, instance, controllerId, targets) => [
                ...(state.fields.hand[targets[0]!] || []).map(c => revealEntity({ entityIds: [c.id], toPlayers: [controllerId] })),
                ...postChoice(state, choiceTemplateId('duress', 'pick'), controllerId, { victim: targets[0]!, filter: 'nonland_mv3' }, instance.id),
            ],
        } satisfies MtgCardDef;
