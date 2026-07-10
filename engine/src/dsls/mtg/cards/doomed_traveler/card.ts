import { findEntity } from '../../../../engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, abilityTemplateId } from '../../types.js';
import { mintAbilityOnStack, mintCreatureTokens } from '../../utils.js';

/**
         * Doomed Traveler — "When Doomed Traveler dies, create a 1/1 white
         * Spirit creature token with flying." A LOOK-BACK trigger (not a
         * handleDeath hook, deliberately): it observes its own CREATURE_DIED
         * from the graveyard, which routes it through the APNAP ordering
         * machinery like any other simultaneous trigger — the whole point of
         * the Blood Artist / Doomed Traveler test case.
         */
export const doomed_traveler = {
            id: 'doomed_traveler', name: 'Doomed Traveler', types: ['creature'], manaCost: 'W',
            text: 'When Doomed Traveler dies, create a 1/1 white Spirit creature token with flying.',
            subtypes: ['Human', 'Soldier'], power: 1, toughness: 1,
            triggers: {
                afterlife: {
                    on: 'CREATURE_DIED',
                    looksBack: true,
                    handle: (state, self, action, index) => {
                        if (action.payload?.entityId !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        return mintAbilityOnStack(state, abilityTemplateId('doomed_traveler', 'afterlife'), self.id, controller, [], index);
                    },
                },
            },
            abilities: {
                afterlife: {
                    activated: false,
                    resolveEffect: (state, instance) => {
                        const controller = (instance.counters?.controller as string | undefined)
                            ?? state.turnState.activePlayerId!;
                        return mintCreatureTokens(state, 'traveler_spirit', controller);
                    },
                },
            },
        } satisfies MtgCardDef;
