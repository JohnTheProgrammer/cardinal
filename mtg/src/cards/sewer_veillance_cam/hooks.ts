/** Bespoke hooks for sewer_veillance_cam — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { isCreatureNow, postChoice } from '../../utils.js';

export const validateCast: NonNullable<MtgCardDef['validateCast']> = () => true;

 // Flash
export const triggers: NonNullable<MtgCardDef['triggers']> = {
                surveil: {
                    on: ['PERMANENT_ENTERED', 'LEFT_BATTLEFIELD'],
                    looksBack: true,
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const owner = (self as MtgCardInstance).owner as string | undefined;
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId ?? owner;
                        if (!controller) return [];
                        const anyCreature = state.players.some(p => (state.fields.battlefield[p] || []).some(c => isCreatureNow(state, c)));
                        if (!anyCreature) return [];
                        return postChoice(state, choiceTemplateId('sewer_veillance_cam', 'twist'), controller, {}, index);
                    },
                },
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
                twist: {
                    name: 'Sewer-veillance Cam: you may tap or untap target creature',
                    validateAnswer: (state, _choice, answer) => {
                        const a = answer as { target?: unknown; tap?: unknown };
                        if (a?.target === null || a?.target === undefined) return true; // the "may"
                        if (typeof a.target !== 'string' || typeof a.tap !== 'boolean') {
                            return 'Answer must be { target, tap: boolean } or { target: null }.';
                        }
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, a.target);
                        return loc && loc.fieldName === 'battlefield' && isCreatureNow(state, loc.entity as MtgCardInstance)
                            ? true : `'${a.target}' is not a creature on the battlefield.`;
                    },
                    resolveChoice: (state, _choice, answer) => {
                        const a = answer as { target?: string | null; tap?: boolean };
                        if (!a.target) return [];
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, a.target);
                        if (!loc || loc.fieldName !== 'battlefield') return [];
                        return [modifyEntityCounter({ entityId: a.target, counterKey: 'tapped', operation: 'set', value: a.tap === true })];
                    },
                },
            };

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                review: {
                    name: 'Sewer-veillance Cam: sacrifice, draw two cards',
                    manaCost: '3U', sacrificeSourceCost: true,
                    resolveEffect: (_state, instance, _c, _targets) => [
                        { type: 'DRAW_CARD', payload: { playerId: instance.counters!.controller as string, count: 2 } },
                    ],
                },
            };
