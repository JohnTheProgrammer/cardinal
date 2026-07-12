/** Bespoke hooks for elspeth_storm_slayer — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { addModifier, findEntity, getCardBehavior, modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { mintFromSeq } from '@cardinal/engine/dsls/shared.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { destroyPermanent, isCreatureNow, manaValue, mintCreatureTokens } from '../../utils.js';

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                recruit: {
                    name: 'Elspeth +1: a Soldier (doubled by herself)', loyaltyCost: 1,
                    resolveEffect: (state, instance, controllerId, _targets) =>
                        mintCreatureTokens(state, 'soldier_token', controllerId, 1),
                },
                skyward: {
                    name: "Elspeth 0: counters + flying until your next turn", loyaltyCost: 0,
                    resolveEffect: (state, instance, controllerId, _targets) => {
                        const mine = (state.fields.battlefield[controllerId] || []).filter(c => isCreatureNow(state, c));
                        const { base: seq, bump } = mintFromSeq(state, mine.length);
                        return [bump, ...mine.flatMap((c, i) => [
                            modifyEntityCounter({ entityId: c.id, counterKey: 'plus1', operation: 'add', value: 1 }),
                            addModifier({ modifier: {
                                instanceId: `skyward_${c.id}_${seq + i}`,
                                sourceInstanceId: instance.counters!.source as string,
                                sourceTemplateId: 'elspeth_storm_slayer',
                                modifierKey: 'skyward', layer: 0, targetId: c.id,
                                counters: { expiresAfterTurn: state.turnState.turnNumber + 1 },
                            } }),
                        ])];
                    },
                },
                smite: {
                    name: 'Elspeth −3: destroy target creature an opponent controls with mana value 3+', loyaltyCost: -3,
                    validateTargets: (state, targets, casterId) => {
                        const loc = targets.length === 1 ? findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!) : null;
                        if (!loc || loc.fieldName !== 'battlefield' || loc.playerId === casterId
                            || !isCreatureNow(state, loc.entity as MtgCardInstance)) return "Target a creature an opponent controls.";
                        return manaValue(getCardBehavior(getMtgDsl(), loc.entity as MtgCardInstance)) >= 3
                            ? true : `'${(loc.entity as MtgCardInstance).name}' has mana value less than 3.`;
                    },
                    resolveEffect: (state, _i, _c, targets) => destroyPermanent(state, targets[0]!),
                },
            };
