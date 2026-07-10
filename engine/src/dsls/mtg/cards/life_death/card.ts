import { addModifier, getCardBehavior } from '../../../../engine/index.js';
import { mintFromSeq } from '../../../shared.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef } from '../../types.js';
import { chosenMethod, currentTypes, enterBattlefield, manaValue } from '../../utils.js';
import { modifyCounter } from '../../writes.js';

export const life_death = {
            id: 'life_death', name: 'Life // Death', types: ['sorcery'], manaCost: 'G',
            text: 'Life {G}: All lands you control become 1/1 creatures until end of turn (still lands). // Death {1}{B}: Return target creature card from your graveyard to the battlefield. You lose life equal to its mana value.',
            requiresMethod: true,
            alternateCosts: {
                life: { name: 'Life {G}', cost: { mana: 'G' } },
                death: { name: 'Death {1}{B}', cost: { mana: '1B' } },
            },
            validateTargets: (state, targets, casterId, self) => {
                if (self?.method !== 'death') return true;
                const card = targets.length === 1 ? (state.fields.graveyard[casterId] || []).find(c => c.id === targets[0]) : undefined;
                return card && getCardBehavior(getMtgDsl(), card).types.includes('creature')
                    ? true : 'Death targets a creature card in your graveyard.';
            },
            resolveEffect: (state, instance, controllerId, targets) => {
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
            },
            modifiers: {
                living_lands: {
                    untilEndOfTurn: true, layer: '7b',
                    modifyTypes: (types) => types.includes('creature') ? types : [...types, 'creature'],
                    calculatePower: () => 1,
                    calculateToughness: () => 1,
                },
            },
        } satisfies MtgCardDef;
