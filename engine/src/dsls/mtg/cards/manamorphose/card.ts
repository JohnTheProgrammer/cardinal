import { MtgCardDef, choiceTemplateId } from '../../types.js';
import { addFloatingMana, postChoice } from '../../utils.js';

export const manamorphose = {
            id: 'manamorphose', name: 'Manamorphose', types: ['instant'], manaCost: '1(RG)',
            text: 'Add two mana in any combination of colors. Draw a card.',
            resolveEffect: (state, instance, controllerId, _t) =>
                postChoice(state, choiceTemplateId('manamorphose', 'fix'), controllerId, {}, instance.id),
            choices: {
                fix: {
                    name: 'Manamorphose: which two mana?',
                    validateAnswer: (_s, _c, answer) => {
                        const m = (answer as { mana?: unknown })?.mana;
                        return typeof m === 'string' && m.length === 2 && [...m].every(ch => 'WUBRG'.includes(ch))
                            ? true : 'Answer must be { mana: <two of WUBRG> }.';
                    },
                    // `{mana: <two of WUBRG>}` is a two-char string the generic soup
                    // never brews (it only emits single `{color}` arms), so without this
                    // hook the seat is offered ZERO legal SUBMIT_CHOICE answers and a
                    // seat-only client hard-stalls. Enumerate every 2-mana combination
                    // (25) — each a string validateAnswer accepts.
                    enumerateAnswers: () => {
                        const out: unknown[] = [];
                        for (const a of 'WUBRG') for (const b of 'WUBRG') out.push({ mana: a + b });
                        return out;
                    },
                    resolveChoice: (_state, _c, answer, chooserId) => [
                        addFloatingMana(chooserId, (answer as { mana: string }).mana),
                        { type: 'DRAW_CARD', payload: { playerId: chooserId } },
                    ],
                },
            },
        } satisfies MtgCardDef;
