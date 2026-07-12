/** Bespoke hooks for blood_artist — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, abilityTemplateId, choiceTemplateId } from '../../types.js';
import { gainLife, mintAbilityOnStack, postChoice, stampTriggerTargets } from '../../utils.js';
import { modifyCounter } from '../../writes.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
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
            };

export const abilities: NonNullable<MtgCardDef['abilities']> = {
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
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
                drain_target: {
                    name: 'Blood Artist: target player loses 1 life',
                    validateAnswer: (state, _choice, answer) =>
                        typeof (answer as { player?: unknown })?.player === 'string'
                            && state.players.includes((answer as { player: string }).player)
                            ? true : 'Answer must be { player: <player id> }.',
                    resolveChoice: (state, _choice, answer) =>
                        stampTriggerTargets(state, abilityTemplateId('blood_artist', 'drain'), [(answer as { player: string }).player]),
                },
            };
