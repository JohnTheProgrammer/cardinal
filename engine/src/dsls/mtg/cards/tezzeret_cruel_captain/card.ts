import { findEntity, getCardBehavior, modifyEntityCounter } from '../../../../engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { expireSourceNotOnBattlefield, isCreatureNow, manaValue, mintEmblem, postLibrarySearch, searchAnswerHooks, searchResolutionActions } from '../../utils.js';

/** Tezzeret, Cruel Captain — a planeswalker with a PASSIVE trigger
         *  (artifact ETB → loyalty), Chandra's emblem minting on −7. */
export const tezzeret_cruel_captain = {
            id: 'tezzeret_cruel_captain', name: 'Tezzeret, Cruel Captain', types: ['planeswalker'], manaCost: '3',
            text: 'Whenever an artifact you control enters, put a loyalty counter on Tezzeret.\n0: Untap target artifact or creature. If it\'s an artifact creature, put a +1/+1 counter on it.\n−3: Search your library for an artifact card with mana value 1 or less, reveal it, put it into your hand, then shuffle.\n−7: You get an emblem with "At the beginning of combat on your turn, put three +1/+1 counters on target artifact you control. If it\'s not a creature, it becomes a 0/0 Robot artifact creature."',
            supertypes: ['Legendary'], subtypes: ['Tezzeret'], loyalty: 4,
            triggers: {
                accrue: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, _index) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        const enteredId = action.payload?.entityId as string | undefined;
                        if (!enteredId || enteredId === self.id) return [];
                        const entered = (state.fields.battlefield[controller] || []).find(c => c.id === enteredId);
                        if (!entered || !getCardBehavior(getMtgDsl(), entered).types.includes('artifact')) return [];
                        return [modifyEntityCounter({ entityId: self.id, counterKey: 'loyalty', operation: 'add', value: 1 })];
                    },
                },
            },
            abilities: {
                jolt: {
                    name: 'Tezzeret 0: untap target artifact or creature', loyaltyCost: 0,
                    validateTargets: (state, targets) => {
                        if (targets.length !== 1) return 'Requires one target artifact or creature.';
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!);
                        if (!loc || loc.fieldName !== 'battlefield') return `'${targets[0]}' is not on the battlefield.`;
                        const b = getCardBehavior(getMtgDsl(), loc.entity as MtgCardInstance);
                        return b.types.includes('artifact') || isCreatureNow(state, loc.entity as MtgCardInstance)
                            ? true : `'${targets[0]}' is not an artifact or creature.`;
                    },
                    resolveEffect: (state, _instance, _c, targets) => {
                        const t = targets[0]!;
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
                        if (!loc || loc.fieldName !== 'battlefield') return [];
                        const perm = loc.entity as MtgCardInstance;
                        const isArtifactCreature = getCardBehavior(getMtgDsl(), perm).types.includes('artifact') && isCreatureNow(state, perm);
                        return [
                            modifyEntityCounter({ entityId: t, counterKey: 'tapped', operation: 'set', value: false }),
                            ...(isArtifactCreature ? [modifyEntityCounter({ entityId: t, counterKey: 'plus1', operation: 'add', value: 1 })] : []),
                        ];
                    },
                },
                salvage: {
                    name: 'Tezzeret −3: tutor an artifact with mana value 1 or less', loyaltyCost: -3,
                    resolveEffect: (state, instance, controllerId, _targets) =>
                        postLibrarySearch(state, choiceTemplateId('tezzeret_cruel_captain', 'search'), controllerId, { source: (instance.counters?.source as string | undefined) ?? instance.id }, instance.id),
                },
                dominion: {
                    name: 'Tezzeret −7: the Robot emblem', loyaltyCost: -7,
                    resolveEffect: (state, _instance, controllerId, _targets) =>
                        mintEmblem(state, controllerId, 'tezzeret_emblem'),
                },
            },
            choices: {
                search: {
                    name: 'Tezzeret: search for an artifact with mana value 1 or less',
                    ...searchAnswerHooks(() => ({ restricted: true, matches: (b) => b.types.includes('artifact') && manaValue(b) <= 1 })),
                    resolveChoice: (state, _choice, answer, chooserId) =>
                        searchResolutionActions(state, chooserId, (answer as { cardId: string | null }).cardId, { toField: 'hand', revealToAll: true }),
                },
            },
        } satisfies MtgCardDef;
