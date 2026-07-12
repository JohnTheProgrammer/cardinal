/** Bespoke hooks for sedgemoor_witch — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, getCardBehavior } from '@cardinal/engine/engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, abilityTemplateId } from '../../types.js';
import { expireSourceNotOnBattlefield, mintAbilityOnStack, mintCreatureTokens } from '../../utils.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                magecraft: {
                    on: 'SPELL_CAST',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller || action.playerId !== controller) return [];
                        const castId = action.payload?.cardId as string | undefined;
                        const cast = castId ? state.fields.stack.find(c => c.id === castId) : undefined;
                        if (!cast) return [];
                        const types = getCardBehavior(getMtgDsl(), cast).types;
                        if (!types.includes('instant') && !types.includes('sorcery')) return [];
                        // Stacked (Doomed Traveler): two Witches on one cast
                        // must not collide on entity_seq.
                        return mintAbilityOnStack(state, abilityTemplateId('sedgemoor_witch', 'brew'), self.id, controller, [], index);
                    },
                },
            };

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                brew: {
                    activated: false,
                    resolveEffect: (state, instance, controllerId) =>
                        mintCreatureTokens(state, 'pest_token', (instance.counters?.controller as string | undefined) ?? controllerId, 1),
                },
            };
