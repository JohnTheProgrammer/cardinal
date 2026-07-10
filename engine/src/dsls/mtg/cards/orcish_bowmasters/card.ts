import { findEntity, getCardBehavior } from '../../../../engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, abilityTemplateId, choiceTemplateId } from '../../types.js';
import { amassOrcs, expireSourceNotOnBattlefield, mintAbilityOnStack, postChoice, targetCreatureOrPlayer } from '../../utils.js';

export const orcish_bowmasters = {
            id: 'orcish_bowmasters', name: 'Orcish Bowmasters', types: ['creature'], manaCost: '1B',
            text: 'Flash. When this creature enters and whenever an opponent draws a card except the first one they draw in each of their draw steps, this creature deals 1 damage to any target. Then amass Orcs 1.',
            subtypes: ['Orc', 'Archer'], power: 1, toughness: 1,
            validateCast: () => true, // Flash
            triggers: {
                volley: {
                    on: ['PERMANENT_ENTERED', 'CARD_DRAWN'],
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        if (action.type === 'PERMANENT_ENTERED') {
                            if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        } else {
                            const drawer = action.payload?.playerId as string | undefined;
                            if (drawer === controller || !drawer) return [];
                            // "…except the first one they draw in each of their
                            // draw steps": approximated as the turn's first draw
                            // during the drawer's own draw step (exact unless an
                            // earlier-phase draw already happened that turn).
                            const ordinal = action.payload?.ordinal as number | undefined;
                            if (state.turnState.phaseId === 'draw'
                                && state.turnState.activePlayerId === drawer && ordinal === 1) return [];
                        }
                        return postChoice(state, choiceTemplateId('orcish_bowmasters', 'aim'), controller, {
                            source: self.id,
                        }, index);
                    },
                },
            },
            choices: {
                aim: {
                    name: 'Orcish Bowmasters: deal 1 damage to any target',
                    validateAnswer: (state, _choice, answer) => {
                        const t = (answer as { target?: unknown })?.target;
                        if (typeof t !== 'string') return 'Answer must be { target: <creature, planeswalker or player id> }.';
                        if (state.players.includes(t)) return true;
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
                        if (loc && loc.fieldName === 'battlefield') {
                            const b = getCardBehavior(getMtgDsl(), loc.entity as MtgCardInstance);
                            if (b.types.includes('creature') || b.types.includes('planeswalker')) return true;
                        }
                        return `'${t}' is not a legal target.`;
                    },
                    resolveChoice: (state, choice, answer, chooserId) =>
                        mintAbilityOnStack(state,
                            abilityTemplateId('orcish_bowmasters', 'volley_hit'),
                            choice.counters!.source as string, chooserId,
                            [(answer as { target: string }).target],
                            choice.id),
                },
            },
            abilities: {
                volley_hit: {
                    name: 'Orcish Bowmasters: 1 damage to the chosen target, then amass Orcs 1',
                    activated: false,
                    validateTargets: targetCreatureOrPlayer,
                    resolveEffect: (state, instance, controllerId, targets) => [
                        { type: 'DAMAGE_TARGET', payload: { targetId: targets[0]!, amount: 1, sourceId: instance.counters?.source } },
                        ...amassOrcs(state, controllerId, 1),
                    ],
                },
            },
        } satisfies MtgCardDef;
