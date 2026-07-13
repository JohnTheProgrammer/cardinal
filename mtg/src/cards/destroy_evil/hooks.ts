/** Bespoke hooks for destroy_evil (data half in card.json) — the abrade
 *  modal shape: zero-cost modes via optionalCosts, per-mode target checks. */
import { findEntity, getCardBehavior } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { calculateToughness, chosenOptionTargets, chosenOptions, destroyPermanent, isCreatureNow } from '../../utils.js';

export const validateOptions: NonNullable<MtgCardDef['validateOptions']> = (state, _card, _casterId, options, optionTargets) => {
    if (options.includes('smite')) {
        const t = optionTargets['smite']?.[0];
        const loc = t ? findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t) : null;
        if (!loc || loc.fieldName !== 'battlefield' || !isCreatureNow(state, loc.entity as MtgCardInstance)
            || calculateToughness(state, loc.entity as MtgCardInstance) < 4) {
            return 'Smite mode: target must be a creature with toughness 4 or greater.';
        }
    }
    if (options.includes('cleanse')) {
        const t = optionTargets['cleanse']?.[0];
        const loc = t ? findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t) : null;
        if (!loc || loc.fieldName !== 'battlefield'
            || !getCardBehavior(getMtgDsl(), loc.entity as MtgCardInstance).types.includes('enchantment')) {
            return 'Cleanse mode: target must be an enchantment on the battlefield.';
        }
    }
    return true;
};

export const validateTargets: NonNullable<MtgCardDef['validateTargets']> = (state, targets) => {
    for (const t of targets) {
        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
        if (!loc || loc.fieldName !== 'battlefield') return `'${t}' is not on the battlefield.`;
    }
    return true;
};

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, instance, _c, _targets) => {
    const opts = chosenOptions(instance);
    const optTargets = chosenOptionTargets(instance);
    const actions: GameAction[] = [];
    for (const mode of ['smite', 'cleanse'] as const) {
        if (opts.includes(mode)) {
            const t = optTargets[mode]?.[0];
            if (t) actions.push(...destroyPermanent(state, t));
        }
    }
    return actions;
};
