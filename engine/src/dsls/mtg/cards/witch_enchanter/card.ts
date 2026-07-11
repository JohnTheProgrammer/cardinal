import { findEntity } from '../../../../engine/index.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { currentTypes, destroyPermanent, expireSourceNotOnBattlefield, postChoice } from '../../utils.js';

export const witch_enchanter = {
            id: 'witch_enchanter', name: 'Witch Enchanter', types: ['creature'], manaCost: '3W',
            text: 'When this creature enters, destroy target artifact or enchantment an opponent controls. // Witch-Blessed Meadow (land back face).',
            subtypes: ['Human', 'Warlock'], power: 2, toughness: 2,
            backFace: 'witch_blessed_meadow',
            triggers: {
                dispel: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        const hasTarget = state.players.some(p => p !== controller
                            && (state.fields.battlefield[p] || []).some(c => {
                                const t = currentTypes(state, c);
                                return t.includes('artifact') || t.includes('enchantment');
                            }));
                        if (!hasTarget) return [];
                        return postChoice(state, choiceTemplateId('witch_enchanter', 'dispel'), controller, {}, index);
                    },
                },
            },
            choices: {
                dispel: {
                    name: "Witch Enchanter: destroy an opponent's artifact or enchantment",
                    // Authored enumeration (batch-5 pool sweep, task #6): the
                    // answer key is not soup-brewable — the choice was latent-
                    // unanswerable at the seat until enumerated here.
                    enumerateAnswers: (state, _choice, chooserId) => {
                        const out: unknown[] = [];
                        for (const pid of state.players) {
                            if (pid === chooserId) continue;
                            for (const perm of state.fields.battlefield[pid] || []) {
                                const t = currentTypes(state, perm);
                                if (t.includes('artifact') || t.includes('enchantment')) out.push({ target: perm.id });
                            }
                        }
                        return out;
                    },
                    validateAnswer: (state, _choice, answer, chooserId) => {
                        const t = (answer as { target?: unknown })?.target;
                        if (typeof t !== 'string') return 'Answer must be { target: <artifact or enchantment id> }.';
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
                        if (!loc || loc.fieldName !== 'battlefield' || loc.playerId === chooserId) {
                            return 'Target must be an artifact or enchantment an opponent controls.';
                        }
                        const types = currentTypes(state, loc.entity as MtgCardInstance);
                        return types.includes('artifact') || types.includes('enchantment')
                            ? true : `'${(loc.entity as MtgCardInstance).name}' is not an artifact or enchantment.`;
                    },
                    resolveChoice: (state, _choice, answer, _chooserId) =>
                        destroyPermanent(state, (answer as { target: string }).target),
                },
            },
        } satisfies MtgCardDef;
