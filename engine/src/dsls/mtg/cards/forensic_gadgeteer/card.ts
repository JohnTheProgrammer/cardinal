import { findEntity, getCardBehavior } from '../../../../engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, abilityTemplateId } from '../../types.js';
import { expireSourceNotOnBattlefield, mintAbilityOnStack, mintCreatureTokens } from '../../utils.js';

/** Forensic Gadgeteer — artifact-cast investigate (stacked) + the
         *  SCOPED ability cost reduction (reduceAbilityCostFor). */
export const forensic_gadgeteer = {
            id: 'forensic_gadgeteer', name: 'Forensic Gadgeteer', types: ['creature'], manaCost: '2U',
            text: 'Whenever you cast an artifact spell, investigate.\nActivated abilities of artifacts you control cost {1} less to activate. This effect can\'t reduce the mana in that cost to less than one mana.',
            subtypes: ['Vedalken', 'Artificer', 'Detective'], power: 2, toughness: 3,
            reduceAbilityCostFor: (state, source) =>
                getCardBehavior(getMtgDsl(), source).types.includes('artifact') ? 1 : 0,
            abilityCostFloor: true,
            triggers: {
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
            },
            abilities: {
                investigate: {
                    activated: false,
                    resolveEffect: (state, instance, controllerId) =>
                        mintCreatureTokens(state, 'clue_token', (instance.counters?.controller as string | undefined) ?? controllerId, 1),
                },
            },
        } satisfies MtgCardDef;
