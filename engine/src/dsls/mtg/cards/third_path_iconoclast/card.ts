import { findEntity, getCardBehavior } from '../../../../engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, abilityTemplateId } from '../../types.js';
import { expireSourceNotOnBattlefield, mintAbilityOnStack, mintCreatureTokens } from '../../utils.js';

/** Third Path Iconoclast — the Saheeli/Servo CAST_SPELL trigger, minting
         *  a Soldier artifact token per noncreature spell. */
export const third_path_iconoclast = {
            id: 'third_path_iconoclast', name: 'Third Path Iconoclast', types: ['creature'], manaCost: 'UR',
            text: 'Whenever you cast a noncreature spell, create a 1/1 colorless Soldier artifact creature token.',
            subtypes: ['Human', 'Monk'], colors: ['U', 'R'], power: 2, toughness: 1,
            triggers: {
                // Stacked (Doomed Traveler pattern), not reflexive: two
                // Iconoclasts on one cast must mint SEPARATELY so each token id
                // reads a fresh sequence — sibling reflexive mints collide
                // (the simultaneity law, spec §4.1a).
                dissent: {
                    on: 'SPELL_CAST',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller || action.playerId !== controller) return [];
                        const castId = action.payload?.cardId as string | undefined;
                        const cast = castId ? state.fields.stack.find(c => c.id === castId) : undefined;
                        if (!cast || getCardBehavior(getMtgDsl(), cast).types.includes('creature')) return [];
                        return mintAbilityOnStack(state, abilityTemplateId('third_path_iconoclast', 'dissent'), self.id, controller, [], index);
                    },
                },
            },
            abilities: {
                dissent: {
                    activated: false,
                    resolveEffect: (state, instance) => {
                        const controller = (instance.counters?.controller as string | undefined) ?? state.turnState.activePlayerId!;
                        return mintCreatureTokens(state, 'soldier_artifact_token', controller, 1);
                    },
                },
            },
        } satisfies MtgCardDef;
