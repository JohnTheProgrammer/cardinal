import { findEntity, modifyEntityCounter } from '../../../../engine/index.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { isCreatureNow, postChoice } from '../../utils.js';

/** Sewer-veillance Cam — flash artifact; enters OR leaves (looksBack)
         *  → may tap or untap target creature; a sac-to-draw-two outlet. */
export const sewer_veillance_cam = {
            id: 'sewer_veillance_cam', name: 'Sewer-veillance Cam', types: ['artifact'], manaCost: 'U',
            text: 'Flash\nWhen this artifact enters or leaves the battlefield, you may tap or untap target creature.\n{3}{U}, Sacrifice this artifact: Draw two cards.',
            validateCast: () => true, // Flash
            triggers: {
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
            },
            choices: {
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
            },
            abilities: {
                review: {
                    name: 'Sewer-veillance Cam: sacrifice, draw two cards',
                    manaCost: '3U', sacrificeSourceCost: true,
                    resolveEffect: (_state, instance, _c, _targets) => [
                        { type: 'DRAW_CARD', payload: { playerId: instance.counters!.controller as string, count: 2 } },
                    ],
                },
            },
        } satisfies MtgCardDef;
