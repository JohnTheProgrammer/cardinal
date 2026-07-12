/** Bespoke hooks for life_death — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { addModifier, getCardBehavior } from '@cardinal/engine/engine/index.js';
import { mintFromSeq } from '@cardinal/engine/dsls/shared.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef } from '../../types.js';
import { chosenMethod, currentTypes, enterBattlefield, manaValue } from '../../utils.js';
import { modifyCounter } from '../../writes.js';

export const validateTargets: NonNullable<MtgCardDef['validateTargets']> = (state, targets, casterId, self) => {
                if (self?.method !== 'death') return true;
                const card = targets.length === 1 ? (state.fields.graveyard[casterId] || []).find(c => c.id === targets[0]) : undefined;
                return card && getCardBehavior(getMtgDsl(), card).types.includes('creature')
                    ? true : 'Death targets a creature card in your graveyard.';
            };

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, instance, controllerId, targets) => {
                if (chosenMethod(instance) === 'death') {
                    const card = (state.fields.graveyard[controllerId] || []).find(c => c.id === targets[0]);
                    if (!card) return [];
                    return [
                        ...enterBattlefield(state, card, controllerId),
                        modifyCounter({ counterId: 'health', playerId: controllerId, operation: 'add', value: -manaValue(getCardBehavior(getMtgDsl(), card)) }),
                    ];
                }
                // Life: every land you control becomes a 1/1 creature (still a
                // land) until end of turn — one row per land (the Deluge shape).
                const lands = (state.fields.battlefield[controllerId] || [])
                    .filter(c => currentTypes(state, c).includes('land'));
                const { base: seq, bump } = mintFromSeq(state, lands.length);
                return [bump, ...lands.map((l, i) => addModifier({ modifier: {
                    instanceId: `awaken_${l.id}_${seq + i}`,
                    sourceInstanceId: instance.id, sourceTemplateId: 'life_death',
                    modifierKey: 'living_lands', layer: 0, targetId: l.id,
                    counters: { untilEndOfTurn: true },
                } }))];
            };

export const modifiers: NonNullable<MtgCardDef['modifiers']> = {
                living_lands: {
                    untilEndOfTurn: true, layer: '7b',
                    modifyTypes: (types) => types.includes('creature') ? types : [...types, 'creature'],
                    calculatePower: () => 1,
                    calculateToughness: () => 1,
                },
            };
