/** Bespoke hooks for forensic_gadgeteer — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, getCardBehavior } from '@cardinal/engine/engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, abilityTemplateId } from '../../types.js';
import { expireSourceNotOnBattlefield, mintAbilityOnStack, mintCreatureTokens } from '../../utils.js';

export const reduceAbilityCostFor: NonNullable<MtgCardDef['reduceAbilityCostFor']> = (state, source) =>
                getCardBehavior(getMtgDsl(), source).types.includes('artifact') ? 1 : 0;

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                casework: {
                    on: 'SPELL_CAST',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller || action.playerId !== controller) return [];
                        const castId = action.payload?.cardId as string | undefined;
                        const cast = castId ? state.fields.stack.find(c => c.id === castId) : undefined;
                        if (!cast || !getCardBehavior(getMtgDsl(), cast).types.includes('artifact')) return [];
                        return mintAbilityOnStack(state, abilityTemplateId('forensic_gadgeteer', 'investigate'), self.id, controller, [], index);
                    },
                },
            };

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                investigate: {
                    activated: false,
                    resolveEffect: (state, instance, controllerId) =>
                        mintCreatureTokens(state, 'clue_token', (instance.counters?.controller as string | undefined) ?? controllerId, 1),
                },
            };
