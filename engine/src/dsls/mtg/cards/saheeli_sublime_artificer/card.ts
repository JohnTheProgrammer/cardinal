import { findEntity, getCardBehavior, modifyEntityCounter } from '../../../../engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, abilityTemplateId } from '../../types.js';
import { currentTypes, expireSourceNotOnBattlefield, mintAbilityOnStack, mintCreatureTokens, registerModifier, transformTo } from '../../utils.js';

export const saheeli_sublime_artificer = {
            id: 'saheeli_sublime_artificer', name: 'Saheeli, Sublime Artificer', types: ['planeswalker'], manaCost: '1(UR)(UR)',
            text: "Whenever you cast a noncreature spell, create a 1/1 colorless Servo artifact creature token. −2: Target artifact you control becomes a copy of another target artifact or creature you control until end of turn, except it's an artifact in addition to its other types.",
            supertypes: ['Legendary'], subtypes: ['Saheeli'], loyalty: 5,
            triggers: {
                // Stacked, not reflexive (Doomed Traveler pattern): the token
                // trigger belongs on the stack (respondable) and stays
                // consistent with Third Path Iconoclast. The sibling-mint
                // collision the pattern guards against (spec §4.1a) isn't
                // reachable here — Saheeli is Legendary, so you can't control
                // two — but the stacked form is the faithful default.
                artistry: {
                    on: 'SPELL_CAST',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller || action.playerId !== controller) return [];
                        const castId = action.payload?.cardId as string | undefined;
                        const cast = castId ? state.fields.stack.find(c => c.id === castId) : undefined;
                        if (!cast || getCardBehavior(getMtgDsl(), cast).types.includes('creature')) return [];
                        return mintAbilityOnStack(state, abilityTemplateId('saheeli_sublime_artificer', 'artistry'), self.id, controller, [], index);
                    },
                },
            },
            abilities: {
                artistry: {
                    activated: false,
                    resolveEffect: (state, instance) => {
                        const controller = (instance.counters?.controller as string | undefined) ?? state.turnState.activePlayerId!;
                        return mintCreatureTokens(state, 'servo_token', controller, 1);
                    },
                },
                mirror_gift: {
                    name: 'Saheeli −2: an artifact becomes a copy until end of turn', loyaltyCost: -2,
                    targetArity: { min: 2, max: 2 }, // copy source + destination composed client-side
                    validateTargets: (state, targets, casterId) => {
                        if (targets.length !== 2) return 'Two targets: your artifact, then your artifact or creature to copy.';
                        const a = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!);
                        if (!a || a.fieldName !== 'battlefield' || a.playerId !== casterId
                            || !currentTypes(state, a.entity as MtgCardInstance).includes('artifact')) {
                            return 'First target must be an artifact you control.';
                        }
                        const b = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[1]!);
                        if (!b || b.fieldName !== 'battlefield' || b.playerId !== casterId
                            || targets[0] === targets[1]) return 'Second target must be ANOTHER artifact or creature you control.';
                        const bt = currentTypes(state, b.entity as MtgCardInstance);
                        return bt.includes('artifact') || bt.includes('creature')
                            ? true : 'Second target must be an artifact or creature.';
                    },
                    resolveEffect: (state, instance, _c, targets) => {
                        const a = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!);
                        const b = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[1]!);
                        if (!a || a.fieldName !== 'battlefield' || !b || b.fieldName !== 'battlefield') return [];
                        const original = (a.entity as MtgCardInstance).entityId;
                        return [
                            // Same-object temp copy (no re-entry, CR 707) + the
                            // cleanup revert stamp + "an artifact in addition".
                            ...transformTo(state, targets[0]!, (b.entity as MtgCardInstance).entityId),
                            modifyEntityCounter({ entityId: targets[0]!, counterKey: 'revertTo', operation: 'set', value: original }),
                            ...registerModifier(state, { key: 'artifact_too', sourceTemplateId: 'saheeli_sublime_artificer', sourceInstanceId: targets[0]!, targetId: targets[0]!, counters: { untilEndOfTurn: true } }),
                        ];
                    },
                },
            },
            modifiers: {
                artifact_too: {
                    modifyTypes: (types) => types.includes('artifact') ? types : [...types, 'artifact'],
                },
            },
        } satisfies MtgCardDef;
