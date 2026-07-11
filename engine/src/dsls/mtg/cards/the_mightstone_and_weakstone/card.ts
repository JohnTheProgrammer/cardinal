import { findEntity } from '../../../../engine/index.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { expireSourceNotOnBattlefield, isCreatureNow, postChoice, registerModifier } from '../../utils.js';

/** The Mightstone and Weakstone — ETB modal (Abrade's zero-cost
         *  optionalCosts) + Workshop-style restricted {C}{C}. */
export const the_mightstone_and_weakstone = {
            id: 'the_mightstone_and_weakstone', name: 'The Mightstone and Weakstone', types: ['artifact'], manaCost: '5',
            text: "When The Mightstone and Weakstone enters, choose one —\n• Draw two cards.\n• Target creature gets -5/-5 until end of turn.\n{T}: Add {C}{C}. This mana can't be spent to cast nonartifact spells.",
            supertypes: ['Legendary'], subtypes: ['Powerstone'],
            manaAbilities: {
                stones: { produces: 'CC', restriction: 'artifact' },
            },
            triggers: {
                unearthed: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        return postChoice(state, choiceTemplateId('the_mightstone_and_weakstone', 'mode'), controller, {}, index);
                    },
                },
            },
            choices: {
                mode: {
                    name: 'Mightstone and Weakstone: draw two, or -5/-5 a creature',
                    // Authored enumeration (batch-5 pool sweep, task #6): the answer
                    // key is not soup-brewable — latent-unanswerable until enumerated.
                    enumerateAnswers: (state) => {
                        const out: unknown[] = [{ mode: 'draw' }];
                        for (const pid of state.players) {
                            for (const c of state.fields.battlefield[pid] || []) out.push({ mode: 'weaken', target: c.id });
                        }
                        return out;
                    },
                    validateAnswer: (state, _choice, answer) => {
                        const a = answer as { mode?: unknown; target?: unknown };
                        if (a?.mode === 'draw') return true;
                        if (a?.mode === 'weaken') {
                            if (typeof a.target !== 'string') return 'Weaken mode needs { target }.';
                            const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, a.target);
                            return loc && loc.fieldName === 'battlefield' && isCreatureNow(state, loc.entity as MtgCardInstance)
                                ? true : `'${a.target}' is not a creature.`;
                        }
                        return "Answer must be { mode: 'draw' } or { mode: 'weaken', target }.";
                    },
                    resolveChoice: (state, _choice, answer, chooserId) => {
                        const a = answer as { mode: string; target?: string };
                        if (a.mode === 'draw') return [{ type: 'DRAW_CARD', payload: { playerId: chooserId, count: 2 } }];
                        const loc = a.target ? findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, a.target) : null;
                        if (!loc || loc.fieldName !== 'battlefield') return [];
                        return registerModifier(state, { key: 'weaken', sourceTemplateId: 'the_mightstone_and_weakstone', sourceInstanceId: a.target!, targetId: a.target! });
                    },
                },
            },
            modifiers: {
                weaken: { untilEndOfTurn: true, calculatePower: (b: number) => b - 5, calculateToughness: (b: number) => b - 5 },
            },
        } satisfies MtgCardDef;
