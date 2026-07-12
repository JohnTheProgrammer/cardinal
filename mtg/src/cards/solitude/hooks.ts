/** Bespoke hooks for solitude — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, getCardBehavior } from '@cardinal/engine/engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, abilityTemplateId, choiceTemplateId } from '../../types.js';
import { calculatePower, chosenMethod, expireSourceNotOnBattlefield, gainLife, mintAbilityOnStack, postChoice } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const validateCast: NonNullable<MtgCardDef['validateCast']> = () => true;

export const triggers: NonNullable<MtgCardDef['triggers']> = {
                etb_exile: {
                    on: 'PERMANENT_ENTERED',
                    label: 'exile up to one other target creature',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        return postChoice(state, choiceTemplateId('solitude', 'banish'), controller, {
                            source: self.id,
                        }, index);
                    },
                },
                evoke_sac: {
                    on: 'PERMANENT_ENTERED',
                    isExpired: expireSourceNotOnBattlefield,
                    handle: (state, self, action, index) => {
                        if ((action.payload?.entityId as string | undefined) !== self.id) return [];
                        if (chosenMethod(self) !== 'evoke') return [];
                        const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
                        if (!controller) return [];
                        // Respondable sacrifice trigger (CR 702.74a).
                        return mintAbilityOnStack(state, abilityTemplateId('solitude', 'sacrifice'), self.id, controller, [], index);
                    },
                },
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
                banish: {
                    name: 'Solitude: exile up to one other target creature',
                    validateAnswer: (state, choice, answer) => {
                        const t = (answer as { target?: unknown })?.target;
                        if (t === null || t === undefined) return true; // "up to one" — decline
                        if (typeof t !== 'string') return 'Answer must be { target: <creature id> } or { target: null }.';
                        if (t === choice.counters?.source) return 'Solitude must exile an OTHER creature.';
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
                        if (loc && loc.fieldName === 'battlefield'
                            && getCardBehavior(getMtgDsl(), loc.entity as MtgCardInstance).types.includes('creature')) return true;
                        return `'${t}' is not a creature on the battlefield.`;
                    },
                    resolveChoice: (state, choice, answer, chooserId) => {
                        const t = (answer as { target?: string | null }).target;
                        if (!t) return [];
                        return mintAbilityOnStack(state, abilityTemplateId('solitude', 'banish_hit'),
                            choice.counters!.source as string, chooserId, [t], choice.id);
                    },
                },
            };

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                banish_hit: {
                    name: 'Solitude: exile the chosen creature (its controller gains life equal to its power)',
                    activated: false,
                    validateTargets: (state, targets) => {
                        const loc = targets[0] ? findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]) : null;
                        return (loc && loc.fieldName === 'battlefield'
                            && getCardBehavior(getMtgDsl(), loc.entity as MtgCardInstance).types.includes('creature'))
                            ? true : `'${targets[0]}' is not a creature on the battlefield.`;
                    },
                    resolveEffect: (state, _instance, _c, targets) => {
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!)!;
                        const perm = loc.entity as MtgCardInstance;
                        return [
                            ...gainLife(state, loc.playerId!, calculatePower(state, perm)),
                            moveEntity({ entityId: perm.id, toField: 'exile', toPlayerId: (perm.owner as string | undefined) ?? loc.playerId! }),
                        ];
                    },
                },
                sacrifice: {
                    activated: false,
                    resolveEffect: (state, instance, _c, _targets) => {
                        const source = instance.counters?.source as string;
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, source);
                        if (!loc || loc.fieldName !== 'battlefield') return [];
                        return [{ type: 'CREATURE_DIED', payload: { entityId: source, toZone: 'graveyard', controllerId: loc.playerId!, permanentType: 'creature' } }];
                    },
                },
            };
