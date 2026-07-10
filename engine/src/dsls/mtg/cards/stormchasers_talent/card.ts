import { findEntity, getCardBehavior, modifyEntityCounter } from '../../../../engine/index.js';
import { GameAction } from '../../../../engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { expireSourceNotOnBattlefield, mintCreatureTokens, postChoice } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const stormchasers_talent = {
            id: 'stormchasers_talent', name: "Stormchaser's Talent", types: ['enchantment'], manaCost: 'U',
            text: 'Class. When this Class enters, create a 1/1 Otter with prowess. {3}{U}: Level 2 — return target instant or sorcery from your graveyard to your hand. {5}{U}: Level 3 — whenever you cast an instant or sorcery, create an Otter.',
            subtypes: ['Class'],
            triggers: {
                enroll: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)!.playerId!;
                        return [
                            modifyEntityCounter({ entityId: self.id, counterKey: 'level', operation: 'set', value: 1 }),
                            ...mintCreatureTokens(state, 'otter_token', controller, 1, { uniq: index }),
                        ];
                    },
                },
                storm_school: {
                    on: 'SPELL_CAST',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if (((self.counters?.level as number | undefined) ?? 1) < 3) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller || action.playerId !== controller) return [];
                        const castId = action.payload?.cardId as string | undefined;
                        const cast = castId ? findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, castId) : null;
                        if (!cast) return [];
                        const b = getCardBehavior(getMtgDsl(), cast.entity as MtgCardInstance);
                        if (!b.types.includes('instant') && !b.types.includes('sorcery')) return [];
                        return mintCreatureTokens(state, 'otter_token', controller, 1, { uniq: index });
                    },
                },
            },
            abilities: {
                level2: {
                    name: 'Level 2 ({3}{U}): return an instant or sorcery to hand', manaCost: '3U', sorceryOnly: true,
                    activationCondition: (state, source) =>
                        ((source.counters?.level as number | undefined) ?? 1) === 1
                            ? true : 'Already level 2 or higher.',
                    resolveEffect: (state, instance, controllerId, _targets) => {
                        const source = instance.counters!.source as string;
                        const actions: GameAction[] = [modifyEntityCounter({ entityId: source, counterKey: 'level', operation: 'set', value: 2 })];
                        if ((state.fields.graveyard[controllerId] || []).some(c => {
                            const b = getCardBehavior(getMtgDsl(), c);
                            return b.types.includes('instant') || b.types.includes('sorcery');
                        })) {
                            actions.push(...postChoice(state, choiceTemplateId('stormchasers_talent', 'recall'), controllerId, {}, instance.id));
                        }
                        return actions;
                    },
                },
                level3: {
                    name: 'Level 3 ({5}{U})', manaCost: '5U', sorceryOnly: true,
                    activationCondition: (state, source) =>
                        ((source.counters?.level as number | undefined) ?? 1) === 2
                            ? true : 'Level 3 requires level 2 first.',
                    resolveEffect: (_state, instance, _c, _targets) => [
                        modifyEntityCounter({ entityId: instance.counters!.source as string, counterKey: 'level', operation: 'set', value: 3 }),
                    ],
                },
            },
            choices: {
                recall: {
                    name: "Stormchaser's Talent: return an instant or sorcery to your hand",
                    validateAnswer: (state, _choice, answer, chooserId) => {
                        const t = (answer as { card?: unknown })?.card;
                        if (typeof t !== 'string') return 'Answer must be { card: <graveyard instant/sorcery id> }.';
                        const card = (state.fields.graveyard[chooserId] || []).find(c => c.id === t);
                        if (!card) return `'${t}' is not in your graveyard.`;
                        const b = getCardBehavior(getMtgDsl(), card);
                        return b.types.includes('instant') || b.types.includes('sorcery')
                            ? true : `'${card.name}' is not an instant or sorcery.`;
                    },
                    resolveChoice: (_state, _choice, answer, chooserId) => [
                        moveEntity({ entityId: (answer as { card: string }).card, toField: 'hand', toPlayerId: chooserId }),
                    ],
                },
            },
        } satisfies MtgCardDef;
