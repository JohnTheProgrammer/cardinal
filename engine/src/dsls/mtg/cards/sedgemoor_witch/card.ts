import { findEntity, getCardBehavior } from '../../../../engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, abilityTemplateId } from '../../types.js';
import { expireSourceNotOnBattlefield, mintAbilityOnStack, mintCreatureTokens } from '../../utils.js';

/** Sedgemoor Witch — the first LIFE-ransom ward (wardLife def-data
         *  through the shared ward_ransom template) + stacked magecraft
         *  Pest mints. */
export const sedgemoor_witch = {
            id: 'sedgemoor_witch', name: 'Sedgemoor Witch', types: ['creature'], manaCost: '2B',
            text: 'Menace\nWard—Pay 3 life.\nMagecraft — Whenever you cast or copy an instant or sorcery spell, create a 1/1 black and green Pest creature token with "When this token dies, you gain 1 life."',
            subtypes: ['Human', 'Warlock'], power: 3, toughness: 2, menace: true, wardLife: 3,
            triggers: {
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
            },
            abilities: {
                brew: {
                    activated: false,
                    resolveEffect: (state, instance, controllerId) =>
                        mintCreatureTokens(state, 'pest_token', (instance.counters?.controller as string | undefined) ?? controllerId, 1),
                },
            },
        } satisfies MtgCardDef;
