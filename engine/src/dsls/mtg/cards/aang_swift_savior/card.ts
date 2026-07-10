import { findEntity, modifyEntityCounter } from '../../../../engine/index.js';
import { GameAction } from '../../../../engine/types.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { expireSourceNotOnBattlefield, isCreatureNow, postChoice, transformTo } from '../../utils.js';
import { moveEntity } from '../../writes.js';

/** Aang, Swift Savior — Appa's airbend grant extended to SPELLS
         *  (a stack target airbends via SPELL_COUNTERED toZone 'exile' + the
         *  standing {2} granted cost); waterbend {8} transform (tapHelp),
         *  Jennifer Walters' in-place transformTo. */
export const aang_swift_savior = {
            id: 'aang_swift_savior', name: 'Aang, Swift Savior', types: ['creature'], manaCost: '1WU',
            text: 'Flash\nFlying\nWhen Aang enters, airbend up to one other target creature or spell. (Exile it. While it\'s exiled, its owner may cast it for {2} rather than its mana cost.)\nWaterbend {8}: Transform Aang.',
            supertypes: ['Legendary'], subtypes: ['Human', 'Avatar', 'Ally'], colors: ['W', 'U'], power: 2, toughness: 3,
            flying: true,
            validateCast: () => true, // Flash
            triggers: {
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
            },
            choices: {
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
            },
            abilities: {
                waterbend: {
                    name: 'Waterbend {8}: Transform Aang', manaCost: '8', tapHelp: true,
                    resolveEffect: (state, instance, _c, _targets) => {
                        const source = instance.counters?.source as string;
                        return findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, source)?.fieldName === 'battlefield'
                            ? transformTo(state, source, 'aang_and_la')
                            : [];
                    },
                },
            },
        } satisfies MtgCardDef;
