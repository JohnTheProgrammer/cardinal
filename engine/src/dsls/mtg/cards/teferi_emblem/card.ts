import { findEntity } from '../../../../engine/index.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { postChoice } from '../../utils.js';
import { moveEntity } from '../../writes.js';

/** Teferi, Hero of Dominaria — +1 with a one-shot delayed end-step
         *  untap row (the Bauble pattern); −3 tucks third from top (moveEntity
         *  index 2); −8 mints a draw-triggered exile emblem. */
export const teferi_emblem = {
            id: 'teferi_emblem', name: 'Emblem — Teferi', types: ['emblem'],
            text: 'Whenever you draw a card, exile target permanent an opponent controls.',
            triggers: {
                erase: {
                    on: 'DRAW_CARD',
                    handle: (state, self, action, index) => {
                        const owner = (self as MtgCardInstance).owner as string | undefined;
                        if (!owner || action.payload?.playerId !== owner) return [];
                        const anyTarget = state.players.filter(p => p !== owner)
                            .some(p => (state.fields.battlefield[p] || []).length > 0);
                        if (!anyTarget) return [];
                        return postChoice(state, choiceTemplateId('teferi_emblem', 'aim'), owner, {}, index);
                    },
                },
            },
            choices: {
                aim: {
                    name: 'Teferi emblem: exile which opposing permanent?',
                    validateAnswer: (state, _choice, answer, chooserId) => {
                        const t = (answer as { target?: unknown })?.target;
                        if (typeof t !== 'string') return 'Answer must be { target: <opposing permanent> }.';
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
                        return loc && loc.fieldName === 'battlefield' && loc.playerId !== chooserId
                            ? true : `'${t}' is not an opposing permanent.`;
                    },
                    resolveChoice: (state, _choice, answer) => {
                        const t = (answer as { target: string }).target;
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
                        if (!loc || loc.fieldName !== 'battlefield') return [];
                        const perm = loc.entity as MtgCardInstance;
                        return [moveEntity({ entityId: t, toField: 'exile', toPlayerId: (perm.owner as string | undefined) ?? loc.playerId! })];
                    },
                },
            },
        } satisfies MtgCardDef;
