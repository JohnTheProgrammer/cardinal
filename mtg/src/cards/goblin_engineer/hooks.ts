/** Bespoke hooks for goblin_engineer — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, getCardBehavior } from '@cardinal/engine/engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { enterBattlefield, expireSourceNotOnBattlefield, manaValue, postLibrarySearch, searchAnswerHooks, searchResolutionActions } from '../../utils.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                stock: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        return postLibrarySearch(state, choiceTemplateId('goblin_engineer', 'search'), controller, { source: self.id }, index);
                    },
                },
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
                search: {
                    name: 'Goblin Engineer: you may search your library for an artifact (to your graveyard)',
                    ...searchAnswerHooks(() => ({ restricted: true, matches: (b) => b.types.includes('artifact') })),
                    resolveChoice: (state, _choice, answer, chooserId) =>
                        searchResolutionActions(state, chooserId, (answer as { cardId: string | null }).cardId, { toField: 'graveyard' }),
                },
            };

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                rebuild: {
                    name: 'Goblin Engineer: return an artifact (MV≤3) from your graveyard to the battlefield',
                    manaCost: 'R', tapCost: true,
                    costComponents: { sacrifice: { type: 'artifact', count: 1 } },
                    validateTargets: (state, targets, casterId) => {
                        if (targets.length !== 1) return 'Requires one target artifact card in your graveyard.';
                        const card = (state.fields.graveyard[casterId] || []).find(c => c.id === targets[0]);
                        if (!card) return `'${targets[0]}' is not in your graveyard.`;
                        const b = getCardBehavior(getMtgDsl(), card);
                        if (!b.types.includes('artifact')) return `'${card.name}' is not an artifact card.`;
                        if (manaValue(b) > 3) return `'${card.name}' has mana value greater than 3.`;
                        return true;
                    },
                    resolveEffect: (state, _instance, controllerId, targets) => {
                        const card = (state.fields.graveyard[controllerId] || []).find(c => c.id === targets[0]);
                        return card ? enterBattlefield(state, card, controllerId) : [];
                    },
                },
            };
