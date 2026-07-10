import { findEntity, getCardBehavior } from '../../../../engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, abilityTemplateId, choiceTemplateId } from '../../types.js';
import { expireSourceNotOnBattlefield, mintAbilityOnStack, mintCreatureTokens, postChoice, targetCreatureOrPlayer } from '../../utils.js';

/** Legion Extruder — ETB deals 2 to any target (Phlage's aim→minted-
         *  damage pattern) + an artifact-fueled Golem factory. The sacrifice
         *  cost uses the new `other:true` flag so the Extruder can't feed
         *  itself to the ability. */
export const legion_extruder = {
            id: 'legion_extruder', name: 'Legion Extruder', types: ['artifact'], manaCost: '1R',
            text: 'When this artifact enters, it deals 2 damage to any target.\n{2}, {T}, Sacrifice another artifact: Create a 3/3 colorless Golem artifact creature token.',
            colors: ['R'],
            triggers: {
                jolt: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        return postChoice(state, choiceTemplateId('legion_extruder', 'aim'), controller, { source: self.id }, index);
                    },
                },
            },
            choices: {
                aim: {
                    name: 'Legion Extruder: deal 2 damage to any target',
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
                        mintAbilityOnStack(state, abilityTemplateId('legion_extruder', 'zap'),
                            choice.counters!.source as string, chooserId,
                            [(answer as { target: string }).target], choice.id),
                },
            },
            abilities: {
                zap: {
                    activated: false,
                    validateTargets: targetCreatureOrPlayer,
                    resolveEffect: (_s, instance, _c, targets) => [
                        { type: 'DAMAGE_TARGET', payload: { targetId: targets[0]!, amount: 2, sourceId: instance.counters?.source } },
                    ],
                },
                fabricate: {
                    name: 'Legion Extruder: sacrifice another artifact, create a 3/3 Golem',
                    manaCost: '2', tapCost: true,
                    costComponents: { sacrifice: { type: 'artifact', count: 1, other: true } },
                    resolveEffect: (state, _instance, controllerId) =>
                        mintCreatureTokens(state, 'golem_3_3_token', controllerId, 1),
                },
            },
        } satisfies MtgCardDef;
