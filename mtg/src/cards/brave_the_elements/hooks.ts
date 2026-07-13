/** Bespoke hooks for brave_the_elements (data half in card.json): resolve
 *  posts a choose-a-color palette choice; the answer mints an until-EOT
 *  protection_from row (the giver_of_runes shape) on each white creature the
 *  caster controls at answer time. */
import { addEffect } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { mintFromSeq } from '@cardinal/engine/dsls/shared.js';
import { MtgCardDef, MtgCardInstance, choiceTemplateId } from '../../types.js';
import { instanceColors, isCreatureNow, postChoice } from '../../utils.js';

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, instance, controllerId, _targets) =>
    postChoice(state, choiceTemplateId('brave_the_elements', 'color'), controllerId, {}, instance.id);

export const choices: NonNullable<MtgCardDef['choices']> = {
    color: {
        name: 'Brave the Elements: protection from which color?',
        validateAnswer: (_s, _choice, answer) => {
            const c = (answer as { color?: unknown })?.color;
            return typeof c === 'string' && 'WUBRG'.includes(c) && c.length === 1
                ? true : 'Answer must be { color: one of WUBRG }.';
        },
        enumerateAnswers: () => ['W', 'U', 'B', 'R', 'G'].map(color => ({ color })),
        resolveChoice: (state, _choice, answer, chooserId) => {
            const color = (answer as { color: string }).color;
            const { base: seq, bump } = mintFromSeq(state, 1);
            const actions: GameAction[] = [bump];
            for (const perm of state.fields.battlefield[chooserId] || []) {
                if (!isCreatureNow(state, perm) || !instanceColors(perm as MtgCardInstance).includes('W')) continue;
                actions.push(addEffect({ effect: {
                    instanceId: `brave_${seq}_${perm.id}`,
                    sourceInstanceId: perm.id, sourceTemplateId: 'brave_the_elements',
                    kind: 'permission', key: 'protection_from', order: 0, targetId: perm.id,
                    counters: { color, untilEndOfTurn: true },
                } }));
            }
            return actions.length > 1 ? actions : [];
        },
    },
};
