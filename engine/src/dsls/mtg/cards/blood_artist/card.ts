import { findEntity } from '../../../../engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, abilityTemplateId, choiceTemplateId } from '../../types.js';
import { gainLife, mintAbilityOnStack, postChoice, stampTriggerTargets } from '../../utils.js';
import { modifyCounter } from '../../writes.js';

/**
         * Blood Artist — "Whenever Blood Artist or another creature dies,
         * target player loses 1 life and you gain 1 life."
         *
         * The look-back rule made real: the trigger fires for deaths in the
         * very batch that killed Blood Artist itself (liveness would normally
         * silence a graveyard source; `looksBack` grants the one posthumous
         * pass before the sweep removes the effect). Its life GAIN is the
         * pool's first — and honors Screaming Nemesis's can't-gain-life brand.
         * "Target player" is chosen as the drain is STACKED (the
         * targeted-trigger pattern), so Leovold-style became-a-target
         * triggers see it and opponents respond knowing the target.
         */
export const blood_artist = {
            id: 'blood_artist', name: 'Blood Artist', types: ['creature'], manaCost: '1B',
            text: 'Whenever Blood Artist or another creature dies, target player loses 1 life and you gain 1 life.',
            subtypes: ['Vampire'], power: 0, toughness: 1,
            triggers: {
                drain: {
                    on: 'CREATURE_DIED',
                    looksBack: true,
                    handle: (state, self, action, index) => {
                        if ((action.payload?.permanentType as string | undefined) !== 'creature') return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        return [
                            ...mintAbilityOnStack(state, abilityTemplateId('blood_artist', 'drain'), self.id, controller, [], index, { targetsPending: true }),
                            ...postChoice(state, choiceTemplateId('blood_artist', 'drain_target'), controller, {}, index),
                        ];
                    },
                },
            },
            abilities: {
                drain: {
                    activated: false,
                    resolveEffect: (state, instance) => {
                        const controller = (instance.counters?.controller as string | undefined)
                            ?? state.turnState.activePlayerId!;
                        const victim = (instance.counters?.targets as string | undefined)
                            || state.players.find(p => p !== controller)!;
                        return [
                            modifyCounter({ counterId: 'health', playerId: victim, operation: 'add', value: -1 }),
                            // "…and you gain 1 life" — THE life-gain path: consults the
                            // Nemesis cant_gain_life brand AND bumps life_gained_this_turn
                            // (so Ocelot Pride's end-step check sees a Blood Artist drain).
                            ...gainLife(state, controller, 1),
                        ];
                    },
                },
            },
            choices: {
                drain_target: {
                    name: 'Blood Artist: target player loses 1 life',
                    validateAnswer: (state, _choice, answer) =>
                        typeof (answer as { player?: unknown })?.player === 'string'
                            && state.players.includes((answer as { player: string }).player)
                            ? true : 'Answer must be { player: <player id> }.',
                    resolveChoice: (state, _choice, answer) =>
                        stampTriggerTargets(state, abilityTemplateId('blood_artist', 'drain'), [(answer as { player: string }).player]),
                },
            },
        } satisfies MtgCardDef;
