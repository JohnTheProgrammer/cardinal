/** Bespoke hooks for aang_swift_savior — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { expireSourceNotOnBattlefield, isCreatureNow, postChoice, transformTo } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const validateCast: NonNullable<MtgCardDef['validateCast']> = () => true;

 // Flash
export const triggers: NonNullable<MtgCardDef['triggers']> = {
                airbend: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        return postChoice(state, choiceTemplateId('aang_swift_savior', 'lift'), controller, { aang: self.id }, index);
                    },
                },
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
                lift: {
                    name: 'Aang: airbend up to one other creature or spell',
                    validateAnswer: (state, choice, answer) => {
                        const t = (answer as { target?: unknown })?.target;
                        if (t === null || t === undefined) return true; // up to one
                        if (typeof t !== 'string') return 'Answer must be { target } or { target: null }.';
                        if (t === choice.counters!.aang) return 'Other targets only.';
                        if (state.fields.stack.some(c => c.id === t && c.counters?.targetsPending !== true)) return true;
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
                        return loc && loc.fieldName === 'battlefield' && isCreatureNow(state, loc.entity as MtgCardInstance)
                            ? true : `'${t}' is not a creature or a spell on the stack.`;
                    },
                    resolveChoice: (state, _choice, answer) => {
                        const t = (answer as { target?: string | null }).target;
                        if (!t) return [];
                        const grant = (id: string, owner: string): GameAction[] => [
                            // Standing permission: located via the IMPULSE path
                            // (impulseTurn >= turn — grantedCastActive is
                            // single-turn), priced via grantedCastCost.
                            modifyEntityCounter({ entityId: id, counterKey: 'grantedCastCost', operation: 'set', value: '2' }),
                            modifyEntityCounter({ entityId: id, counterKey: 'impulseTurn', operation: 'set', value: 9999 }),
                            modifyEntityCounter({ entityId: id, counterKey: 'impulsePlayableBy', operation: 'set', value: owner }),
                        ];
                        const spell = state.fields.stack.find(c => c.id === t);
                        if (spell) {
                            const owner = (spell.owner as string | undefined) ?? (spell.counters?.controller as string);
                            return [
                                { type: 'SPELL_COUNTERED', payload: { targetId: t, toZone: 'exile' } },
                                ...grant(t, owner),
                            ];
                        }
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
                        if (!loc || loc.fieldName !== 'battlefield') return [];
                        const perm = loc.entity as MtgCardInstance;
                        const owner = (perm.owner as string | undefined) ?? loc.playerId!;
                        return [
                            moveEntity({ entityId: t, toField: 'exile', toPlayerId: owner }),
                            ...grant(t, owner),
                        ];
                    },
                },
            };

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                waterbend: {
                    name: 'Waterbend {8}: Transform Aang', manaCost: '8', tapHelp: true,
                    resolveEffect: (state, instance, _c, _targets) => {
                        const source = instance.counters?.source as string;
                        return findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, source)?.fieldName === 'battlefield'
                            ? transformTo(state, source, 'aang_and_la')
                            : [];
                    },
                },
            };
