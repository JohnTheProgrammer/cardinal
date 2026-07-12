/** Bespoke hooks for thieving_skydiver — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, getCardBehavior, modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { expireSourceNotOnBattlefield, gainControl, manaValue, postChoice } from '../../utils.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                heist: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const x = ((self as MtgCardInstance).counters?.x as number | undefined) ?? 0;
                        if (x === 0) return []; // not kicked
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        const anyMark = state.players.some(p => (state.fields.battlefield[p] || []).some(c => {
                            const b = getCardBehavior(getMtgDsl(), c);
                            return b.types.includes('artifact') && manaValue(b) <= x;
                        }));
                        if (!anyMark) return [];
                        return postChoice(state, choiceTemplateId('thieving_skydiver', 'steal'), controller, { thief: self.id, x }, index);
                    },
                },
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
                steal: {
                    name: 'Thieving Skydiver: gain control of which artifact (mana value ≤ X)?',
                    validateAnswer: (state, choice, answer) => {
                        const t = (answer as { target?: unknown })?.target;
                        if (typeof t !== 'string') return 'Answer must be { target: <artifact id> }.';
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
                        if (!loc || loc.fieldName !== 'battlefield') return `'${t}' is not on the battlefield.`;
                        const b = getCardBehavior(getMtgDsl(), loc.entity as MtgCardInstance);
                        if (!b.types.includes('artifact')) return `'${(loc.entity as MtgCardInstance).name}' is not an artifact.`;
                        return manaValue(b) <= (choice.counters!.x as number) ? true : `'${(loc.entity as MtgCardInstance).name}' has mana value greater than X.`;
                    },
                    resolveChoice: (state, choice, answer, chooserId) => {
                        const t = (answer as { target: string }).target;
                        const thief = choice.counters!.thief as string;
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
                        if (!loc || loc.fieldName !== 'battlefield') return [];
                        const b = getCardBehavior(getMtgDsl(), loc.entity as MtgCardInstance);
                        return [
                            ...gainControl(state, t, chooserId),
                            ...((b.subtypes ?? []).includes('Equipment') && findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, thief)?.fieldName === 'battlefield'
                                ? [
                                    modifyEntityCounter({ entityId: t, counterKey: 'attachedTo', operation: 'set', value: thief }),
                                    modifyEntityCounter({ entityId: t, counterKey: 'attachedSeq', operation: 'set', value: state.counters.entity_seq as number }),
                                ] : []),
                        ];
                    },
                },
            };
