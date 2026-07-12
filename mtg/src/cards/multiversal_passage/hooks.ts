/** Bespoke hooks for multiversal_passage — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { expireSourceNotOnBattlefield, postChoice } from '../../utils.js';
import { modifyCounter } from '../../writes.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                attune: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        return postChoice(state, choiceTemplateId('multiversal_passage', 'attune'), controller, { land: self.id }, index);
                    },
                },
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
                attune: {
                    name: 'Multiversal Passage: choose a basic land type (and pay 2 life to enter untapped?)',
                    validateAnswer: (state, _choice, answer, chooserId) => {
                        const a = answer as { type?: unknown; payLife?: unknown };
                        if (typeof a.type !== 'string' || !['Plains', 'Island', 'Swamp', 'Mountain', 'Forest'].includes(a.type)) {
                            return 'Answer must name a basic land type.';
                        }
                        if (typeof a.payLife !== 'boolean') return 'Answer must include { payLife: boolean }.';
                        if (a.payLife && (state.counters.health[chooserId] ?? 0) < 2) return 'Cannot pay 2 life.';
                        return true;
                    },
                    // `{type, payLife}` is a paired shape the generic soup never brews,
                    // so without this hook the seat is offered ZERO legal SUBMIT_CHOICE
                    // answers and a seat-only client hard-stalls. Enumerate each basic
                    // land type × the affordable payLife arms (pay-2 only when able).
                    enumerateAnswers: (state, _choice, chooserId) => {
                        const canPay = (state.counters.health[chooserId] ?? 0) >= 2;
                        const out: unknown[] = [];
                        for (const type of ['Plains', 'Island', 'Swamp', 'Mountain', 'Forest']) {
                            out.push({ type, payLife: false });
                            if (canPay) out.push({ type, payLife: true });
                        }
                        return out;
                    },
                    resolveChoice: (state, choice, answer, chooserId) => {
                        const a = answer as { type: string; payLife: boolean };
                        const land = choice.counters!.land as string;
                        if (!findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, land)) return [];
                        return [
                            modifyEntityCounter({ entityId: land, counterKey: 'chosenType', operation: 'set', value: a.type }),
                            ...(a.payLife
                                ? [modifyCounter({ counterId: 'health', playerId: chooserId, operation: 'add', value: -2 })]
                                : [modifyEntityCounter({ entityId: land, counterKey: 'tapped', operation: 'set', value: true })]),
                        ];
                    },
                },
            };
