/** Bespoke hooks for grist_the_hunger_tide — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, getCardBehavior, modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { currentTypes, destroyPermanent, isCreatureNow, mintCreatureTokens, postChoice } from '../../utils.js';
import { modifyCounter, moveEntity } from '../../writes.js';

export const modifiers: NonNullable<MtgCardDef['modifiers']> = {
                pw_only: { modifyTypes: (types) => types.filter(t => t !== 'creature') },
            };

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                swarm: {
                    name: 'Grist +1: Insect, mill, repeat while it feeds', loyaltyCost: 1,
                    resolveEffect: (state, instance, controllerId, _targets) => {
                        // Deterministic at resolution: mill until the milled
                        // card is not an Insect card, minting per iteration.
                        const deck = state.fields.deck[controllerId] || [];
                        // Every mint here is computed against ONE resolution
                        // snapshot, so each needs a distinct `uniq` or the ids
                        // collide at PLACE_ENTITY (spec §4.1a — seq-only mint).
                        let mintIdx = 0;
                        const actions: GameAction[] = [...mintCreatureTokens(state, 'insect_token', controllerId, 1, { uniq: mintIdx++ })];
                        const source = instance.counters!.source as string;
                        for (const milled of deck) {
                            actions.push(moveEntity({ entityId: milled.id, toField: 'graveyard', toPlayerId: controllerId }));
                            const b = getCardBehavior(getMtgDsl(), milled);
                            if (!(b.subtypes ?? []).includes('Insect')) break;
                            actions.push(modifyEntityCounter({ entityId: source, counterKey: 'loyalty', operation: 'add', value: 1 }));
                            actions.push(...mintCreatureTokens(state, 'insect_token', controllerId, 1, { uniq: mintIdx++ }));
                        }
                        return actions;
                    },
                },
                consume: {
                    name: 'Grist −2: feed the swarm', loyaltyCost: -2,
                    resolveEffect: (state, instance, controllerId, _targets) =>
                        (state.fields.battlefield[controllerId] || []).some(c => isCreatureNow(state, c))
                            ? postChoice(state, choiceTemplateId('grist_the_hunger_tide', 'feed'), controllerId, {}, instance.id)
                            : [],
                },
                tide: {
                    name: 'Grist −5: drain per dead creature', loyaltyCost: -5,
                    resolveEffect: (state, _i, controllerId, _targets) => {
                        const n = (state.fields.graveyard[controllerId] || [])
                            .filter(c => getCardBehavior(getMtgDsl(), c).types.includes('creature')).length;
                        if (n === 0) return [];
                        return state.players.filter(p => p !== controllerId).map(p =>
                            modifyCounter({ counterId: 'health', playerId: p, operation: 'add', value: -n }));
                    },
                },
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
                feed: {
                    name: 'Grist: you may sacrifice a creature, then destroy a creature or planeswalker (or decline)',
                    validateAnswer: (state, _choice, answer, chooserId) => {
                        const a = answer as { sacrifice?: unknown; target?: unknown; decline?: unknown };
                        // "You MAY sacrifice a creature" — declining is a legal answer (nothing happens).
                        if (a.decline === true || a.sacrifice === null) return true;
                        if (typeof a.sacrifice !== 'string') return 'Answer must be { sacrifice, target } or { decline: true }.';
                        const perm = (state.fields.battlefield[chooserId] || []).find(c => c.id === a.sacrifice);
                        if (!perm || !isCreatureNow(state, perm)) return `'${a.sacrifice}' is not a creature you control.`;
                        const loc = typeof a.target === 'string' ? findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, a.target) : null;
                        if (!loc || loc.fieldName !== 'battlefield') return 'target must be a creature or planeswalker.';
                        const t = currentTypes(state, loc.entity as MtgCardInstance);
                        return t.includes('creature') || t.includes('planeswalker') ? true : 'target must be a creature or planeswalker.';
                    },
                    resolveChoice: (state, _choice, answer, chooserId) => {
                        const a = answer as { sacrifice?: string | null; target?: string; decline?: boolean };
                        if (a.decline === true || !a.sacrifice) return []; // declined the optional sacrifice → no destroy (reflexive)
                        return [
                            { type: 'CREATURE_DIED', payload: { entityId: a.sacrifice, toZone: 'graveyard', controllerId: chooserId, permanentType: 'creature' } },
                            ...destroyPermanent(state, a.target!),
                        ];
                    },
                },
            };
