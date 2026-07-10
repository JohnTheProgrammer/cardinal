import { findEntity, getCardBehavior, modifyEntityCounter } from '../../../../engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, isPermanent } from '../../types.js';
import { cardTypeCountInGraveyards, transformTo } from '../../utils.js';

export const shifting_woodland = {
            id: 'shifting_woodland', name: 'Shifting Woodland', types: ['land'],
            text: 'This land enters tapped unless you control a Forest. {T}: Add {G}. Delirium — {2}{G}{G}: This land becomes a copy of target permanent card in your graveyard until end of turn. Activate only if there are four or more card types among cards in your graveyard.',
            producesMana: 'G',
            entersTappedIf: (state, controllerId) =>
                !(state.fields.battlefield[controllerId] || []).some(c =>
                    (getCardBehavior(getMtgDsl(), c).subtypes ?? []).includes('Forest')),
            abilities: {
                shift: {
                    name: 'Shifting Woodland: become a copy of a permanent card in your graveyard (until end of turn)',
                    manaCost: '2GG',
                    activationCondition: (state, source, pid) =>
                        cardTypeCountInGraveyards(state, [pid]) >= 4
                            ? true : 'Delirium: four or more card types among cards in your graveyard required.',
                    validateTargets: (state, targets, casterId) => {
                        const card = targets.length === 1 ? (state.fields.graveyard[casterId] || []).find(c => c.id === targets[0]) : undefined;
                        return card && isPermanent(getCardBehavior(getMtgDsl(), card))
                            ? true : 'Target a permanent card in your graveyard.';
                    },
                    resolveEffect: (state, instance, _c, targets) => {
                        const source = instance.counters!.source as string;
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, source);
                        if (!loc || loc.fieldName !== 'battlefield') return [];
                        const card = (state.fields.graveyard[loc.playerId!] || []).find(c => c.id === targets[0]);
                        if (!card) return [];
                        return [
                            ...transformTo(state, source, card.entityId),
                            modifyEntityCounter({ entityId: source, counterKey: 'revertTo', operation: 'set', value: 'shifting_woodland' }),
                        ];
                    },
                },
            },
        } satisfies MtgCardDef;
