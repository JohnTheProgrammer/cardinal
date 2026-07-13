/** Bespoke hooks for warden_of_the_inner_sky (data half in card.json): a
 *  tapPermanents-cost ability (types filter — the Warden extension) with a
 *  scry rider, and a SELF modifier granting flying+vigilance while the
 *  counter threshold holds (matchTarget re-evaluated live: presence-derived,
 *  no lifecycle). */
import { findEntity } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { scryActions, scryChoiceDef, sorcerySpeed } from '../../utils.js';

export const abilities: NonNullable<MtgCardDef['abilities']> = {
    drill: {
        name: 'Warden: tap three artifacts/creatures — +1/+1 counter, scry 1',
        costComponents: { tapPermanents: { count: 3, types: ['artifact', 'creature'] } },
        activationCondition: (state, source) => sorcerySpeed(state, source as never, (findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, source.id)?.playerId)!),
        resolveEffect: (state, instance, controllerId, _targets) => {
            const source = instance.counters!.source as string;
            return [
                modifyEntityCounter({ entityId: source, counterKey: 'plus1', operation: 'add', value: 1 }),
                ...scryActions(state, 'warden_of_the_inner_sky', controllerId, 1, instance.id),
            ];
        },
    },
};

export const choices: NonNullable<MtgCardDef['choices']> = { scry: scryChoiceDef(1) };

export const modifiers: NonNullable<MtgCardDef['modifiers']> = {
    ascendant: {
        aura: true, layer: '7c',
        grantKeywords: ['flying', 'vigilance'],
        // Self-only, threshold-gated: "three or more counters on it" (any
        // counters — +1/+1 is the only numeric counter it accrues here).
        matchTarget: (_state, source, target) =>
            target.id === source.id
            && (((target as MtgCardInstance).counters?.plus1 as number | undefined) ?? 0) >= 3,
    },
};
