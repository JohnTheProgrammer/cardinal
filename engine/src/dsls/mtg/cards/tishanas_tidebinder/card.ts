import { findEntity, getCardBehavior, modifyEntityCounter, removeEntity } from '../../../../engine/index.js';
import { GameAction } from '../../../../engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { expireSourceNotOnBattlefield, postChoice } from '../../utils.js';

/** Tishana's Tidebinder — counters an ABILITY on the stack
         *  (removeEntity — the ward idiom) and silences its permanent source
         *  via abilitiesLost, LINKED to the Tidebinder: its own leave trigger
         *  lifts the stamp. */
export const tishanas_tidebinder = {
            id: 'tishanas_tidebinder', name: "Tishana's Tidebinder", types: ['creature'], manaCost: '2U',
            text: 'Flash\nWhen this creature enters, counter up to one target activated or triggered ability. If an ability of an artifact, creature, or planeswalker is countered this way, that permanent loses all abilities for as long as this creature remains on the battlefield.',
            subtypes: ['Merfolk', 'Wizard'], power: 3, toughness: 2,
            validateCast: () => true, // Flash
            triggers: {
                clamp: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        return postChoice(state, choiceTemplateId('tishanas_tidebinder', 'aim'), controller, { binder: self.id }, index);
                    },
                },
                unclamp: {
                    on: 'LEFT_BATTLEFIELD',
                    looksBack: true,
                    handle: (state, self, action, _index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const silenced = (self as MtgCardInstance).counters?.silenced as string | undefined;
                        if (!silenced) return [];
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, silenced);
                        if (!loc || loc.fieldName !== 'battlefield') return [];
                        return [modifyEntityCounter({ entityId: silenced, counterKey: 'abilitiesLost', operation: 'set', value: false })];
                    },
                },
            },
            choices: {
                aim: {
                    name: "Tishana's Tidebinder: counter up to one activated or triggered ability",
                    validateAnswer: (state, _choice, answer) => {
                        const t = (answer as { target?: unknown })?.target;
                        if (t === null || t === undefined) return true; // up to one
                        if (typeof t !== 'string') return 'Answer must be { target } or { target: null }.';
                        const obj = state.fields.stack.find(c => c.id === t);
                        return obj && getCardBehavior(getMtgDsl(), obj).types.includes('ability')
                            ? true : `'${t}' is not an ability on the stack.`;
                    },
                    resolveChoice: (state, choice, answer) => {
                        const t = (answer as { target?: string | null }).target;
                        if (!t) return [];
                        const obj = state.fields.stack.find(c => c.id === t);
                        if (!obj) return [];
                        const actions: GameAction[] = [removeEntity({ entityId: t })];
                        const srcId = obj.counters?.source as string | undefined;
                        const srcLoc = srcId ? findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, srcId) : null;
                        if (srcLoc && srcLoc.fieldName === 'battlefield') {
                            const types = getCardBehavior(getMtgDsl(), srcLoc.entity as MtgCardInstance).types;
                            if (types.includes('artifact') || types.includes('creature') || types.includes('planeswalker')) {
                                actions.push(modifyEntityCounter({ entityId: srcId!, counterKey: 'abilitiesLost', operation: 'set', value: true }));
                                actions.push(modifyEntityCounter({ entityId: choice.counters!.binder as string, counterKey: 'silenced', operation: 'set', value: srcId! }));
                            }
                        }
                        return actions;
                    },
                },
            },
        } satisfies MtgCardDef;
