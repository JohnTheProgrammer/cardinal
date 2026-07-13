/** Bespoke hooks for academic_dispute (data half in card.json). DIVERGENCES
 *  (text states implemented behavior): "blocks this turn if able" is dropped
 *  (no must-block machinery yet — the mirror of mustAttack, promotion
 *  candidate); the "may" on reach is always-on; LEARN has no wishboard
 *  ("outside the game"), so it is its loot half: discard a card to draw, or
 *  decline. The learn choice is the shared shape future Lessons reuse. */
import { findEntity } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, choiceTemplateId } from '../../types.js';
import { postChoice, registerModifier } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, instance, controllerId, targets) => [
    ...(targets[0] && findEntity(state, targets[0])
        ? registerModifier(state, { key: 'longarm', sourceTemplateId: 'academic_dispute', sourceInstanceId: instance.id, targetId: targets[0] })
        : []),
    ...((state.fields.hand[controllerId] || []).length > 0
        ? postChoice(state, choiceTemplateId('academic_dispute', 'learn'), controllerId, {}, instance.id)
        : []),
];

export const modifiers: NonNullable<MtgCardDef['modifiers']> = {
    longarm: { untilEndOfTurn: true, grantKeywords: ['reach'] },
};

export const choices: NonNullable<MtgCardDef['choices']> = {
    learn: {
        name: 'Learn: discard a card to draw a card? (or decline)',
        validateAnswer: (state, _choice, answer, chooserId) => {
            const a = answer as { decline?: boolean; discard?: unknown };
            if (a.decline === true) return true;
            if (typeof a.discard !== 'string') return 'Answer { discard: <a card in your hand> } or { decline: true }.';
            return (state.fields.hand[chooserId] || []).some(c => c.id === a.discard)
                ? true : `'${a.discard}' is not in your hand.`;
        },
        enumerateAnswers: (state, _choice, chooserId) => [
            { decline: true },
            ...(state.fields.hand[chooserId] || []).map(c => ({ discard: c.id })),
        ],
        resolveChoice: (state, _choice, answer, chooserId) => {
            const a = answer as { decline?: boolean; discard?: string };
            if (a.decline === true || !a.discard) return [];
            const card = (state.fields.hand[chooserId] || []).find(c => c.id === a.discard);
            if (!card) return [];
            return [
                moveEntity({ entityId: a.discard, toField: 'graveyard', toPlayerId: (card.owner as string | undefined) ?? chooserId }),
                { type: 'DRAW_CARD', payload: { playerId: chooserId } },
            ];
        },
    },
};
