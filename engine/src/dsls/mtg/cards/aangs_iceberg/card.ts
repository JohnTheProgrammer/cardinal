import { findEntity } from '../../../../engine/index.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, abilityTemplateId, choiceTemplateId } from '../../types.js';
import { currentTypes, declineTriggerTargets, expireSourceNotOnBattlefield, mintAbilityOnStack, postChoice, scryActions, scryChoiceDef, stampTriggerTargets } from '../../utils.js';
import { jailAbility, jailerReleaseTrigger } from '../shared/builders.js';

export const aangs_iceberg = {
            id: 'aangs_iceberg', name: "Aang's Iceberg", types: ['enchantment'], manaCost: '2W',
            text: 'Flash. When this enchantment enters, exile up to one other target nonland permanent until this enchantment leaves the battlefield. Waterbend {3}: Sacrifice this enchantment. If you do, scry 2.',
            validateCast: () => true, // Flash
            triggers: {
                bind: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)!.playerId!;
                        const anyLegal = state.players.some(p => (state.fields.battlefield[p] || []).some(c =>
                            c.id !== self.id && !currentTypes(state, c).includes('land')));
                        if (!anyLegal) return [];
                        return [
                            ...mintAbilityOnStack(state, abilityTemplateId('aangs_iceberg', 'bind'), self.id, controller, [], index, { targetsPending: true }),
                            ...postChoice(state, choiceTemplateId('aangs_iceberg', 'freeze_pick'), controller, { jailer: self.id }, index),
                        ];
                    },
                },
                release: jailerReleaseTrigger('aangs_iceberg'),
            },
            abilities: {
                bind: jailAbility('aangs_iceberg'),
                melt: {
                    name: "Aang's Iceberg: waterbend {3} — sacrifice, scry 2",
                    manaCost: '3', tapHelp: true, sacrificeSourceCost: true,
                    resolveEffect: (state, instance, controllerId, _t) =>
                        scryActions(state, 'aangs_iceberg', controllerId, 2, instance.id),
                },
            },
            choices: {
                scry: scryChoiceDef(2),
                freeze_pick: {
                    targeted: true,
                    name: "Aang's Iceberg: freeze which other nonland permanent? (or decline)",
                    validateAnswer: (state, choice, answer, _chooserId) => {
                        const t = (answer as { target?: unknown })?.target;
                        if (t === null || t === undefined) return true; // "up to one"
                        if (typeof t !== 'string') return 'Answer must be { target } or { target: null }.';
                        if (t === choice.counters!.jailer) return 'Another permanent.';
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
                        return loc && loc.fieldName === 'battlefield' && !currentTypes(state, loc.entity as MtgCardInstance).includes('land')
                            ? true : `'${t}' is not a nonland permanent.`;
                    },
                    resolveChoice: (state, _choice, answer) => {
                        const t = (answer as { target?: string | null }).target;
                        if (!t) return declineTriggerTargets(state, abilityTemplateId('aangs_iceberg', 'bind'));
                        return stampTriggerTargets(state, abilityTemplateId('aangs_iceberg', 'bind'), [t]);
                    },
                },
            },
        } satisfies MtgCardDef;
