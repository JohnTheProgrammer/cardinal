/** Bespoke hooks for academic_dispute (data half in card.json): the target
 *  gains reach and MUST BLOCK this turn if able (the mustBlock keyword —
 *  declare_blockers enforces it). LEARN: the game format registers no
 *  outside-the-game pool, so the reveal arm is vacuously unavailable and
 *  the loot half (discard to draw, or decline) is the whole ability —
 *  rules-correct until sideboards exist. */
import { findEntity } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, choiceTemplateId } from '../../types.js';
import { postChoice, registerModifier } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, instance, controllerId, targets) => [
    // "blocks this turn if able" is mandatory; the reach is a MAY — its own
    // confirm below.
    ...(targets[0] && findEntity(state, targets[0])
        ? [
            ...registerModifier(state, { key: 'longarm', sourceTemplateId: 'academic_dispute', sourceInstanceId: instance.id, targetId: targets[0] }),
            ...postChoice(state, choiceTemplateId('academic_dispute', 'stretch'), controllerId, { target: targets[0] }, instance.id),
        ]
        : []),
    ...((state.fields.hand[controllerId] || []).length > 0
        ? postChoice(state, choiceTemplateId('academic_dispute', 'learn'), controllerId, {}, instance.id)
        : []),
];

export const modifiers: NonNullable<MtgCardDef['modifiers']> = {
    longarm: { untilEndOfTurn: true, grantKeywords: ['mustBlock'] },
    longarm_reach: { untilEndOfTurn: true, grantKeywords: ['reach'] },
};

export const choices: NonNullable<MtgCardDef['choices']> = {
    stretch: {
        name: 'Academic Dispute: have the creature gain reach until end of turn?',
        validateAnswer: (_s, _c, answer) =>
            typeof (answer as { reach?: unknown })?.reach === 'boolean' ? true : 'Answer must be { reach: boolean }.',
        enumerateAnswers: () => [{ reach: true }, { reach: false }],
        resolveChoice: (state, choice, answer, _chooserId) => {
            if ((answer as { reach: boolean }).reach !== true) return [];
            const t = choice.counters!.target as string;
            return findEntity(state, t)
                ? registerModifier(state, { key: 'longarm_reach', sourceTemplateId: 'academic_dispute', sourceInstanceId: `${choice.id}_reach`, targetId: t })
                : [];
        },
    },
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
