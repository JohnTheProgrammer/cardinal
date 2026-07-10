import { findEntity, modifyEntityCounter } from '../../../../engine/index.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { expireSourceNotOnBattlefield, isCreatureNow, postChoice } from '../../utils.js';

/** The Wondrous Wasp — the Tidebinder linked-silence idiom: tap +
         *  abilitiesLost, lifted by the Wasp\'s own leave trigger. */
export const the_wondrous_wasp = {
            id: 'the_wondrous_wasp', name: 'The Wondrous Wasp', types: ['creature'], manaCost: '1U',
            text: "Flash\nFlying\nWasp's Sting — When The Wondrous Wasp enters, tap up to one target creature. It loses all abilities for as long as The Wondrous Wasp remains on the battlefield.",
            supertypes: ['Legendary'], subtypes: ['Human', 'Hero'], power: 2, toughness: 1, flying: true,
            validateCast: () => true, // Flash
            triggers: {
                sting: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        return postChoice(state, choiceTemplateId('the_wondrous_wasp', 'aim'), controller, { wasp: self.id }, index);
                    },
                },
                soothe: {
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
                    name: "Wasp's Sting: tap and silence up to one target creature",
                    validateAnswer: (state, _choice, answer) => {
                        const t = (answer as { target?: unknown })?.target;
                        if (t === null || t === undefined) return true; // up to one
                        if (typeof t !== 'string') return 'Answer must be { target } or { target: null }.';
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
                        return loc && loc.fieldName === 'battlefield' && isCreatureNow(state, loc.entity as MtgCardInstance)
                            ? true : `'${t}' is not a creature.`;
                    },
                    resolveChoice: (state, choice, answer) => {
                        const t = (answer as { target?: string | null }).target;
                        if (!t) return [];
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
                        if (!loc || loc.fieldName !== 'battlefield') return [];
                        return [
                            modifyEntityCounter({ entityId: t, counterKey: 'tapped', operation: 'set', value: true }),
                            modifyEntityCounter({ entityId: t, counterKey: 'abilitiesLost', operation: 'set', value: true }),
                            modifyEntityCounter({ entityId: choice.counters!.wasp as string, counterKey: 'silenced', operation: 'set', value: t }),
                        ];
                    },
                },
            },
        } satisfies MtgCardDef;
