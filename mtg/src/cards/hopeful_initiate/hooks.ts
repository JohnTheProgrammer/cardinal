/** Bespoke hooks for hopeful_initiate (data half in card.json). Training is
 *  the pool's FIRST instance (promotion candidate at the third): a
 *  DECLARE_ATTACKERS trigger — self attacking alongside a higher-power
 *  attacker gains a +1/+1 counter. The removal ability rides the new
 *  removePlus1Among cost kind. */
import { findEntity, getCardBehavior, modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { calculatePower, destroyPermanent, expireSourceNotOnBattlefield } from '../../utils.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
    training: {
        on: 'DECLARE_ATTACKERS',
        isExpired: expireSourceNotOnBattlefield,
        handle: (state, self, action, _index) => {
            const ids = (action.payload?.attackerIds as string[] | undefined) ?? [];
            if (!ids.includes(self.id)) return [];
            const me = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id);
            if (!me || me.fieldName !== 'battlefield') return [];
            const myPower = calculatePower(state, me.entity as MtgCardInstance);
            const mightier = ids.some(id => {
                if (id === self.id) return false;
                const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, id);
                return !!loc && loc.fieldName === 'battlefield'
                    && calculatePower(state, loc.entity as MtgCardInstance) > myPower;
            });
            if (!mightier) return [];
            return [modifyEntityCounter({ entityId: self.id, counterKey: 'plus1', operation: 'add', value: 1 })];
        },
    },
};

export const abilities: NonNullable<MtgCardDef['abilities']> = {
    unmake: {
        name: 'Hopeful Initiate: remove two +1/+1 counters — destroy target artifact or enchantment',
        manaCost: '2W',
        costComponents: { removePlus1Among: { count: 2 } },
        targetArity: { min: 1, max: 1 },
        validateTargets: (state, targets) => {
            const loc = targets.length === 1 ? findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!) : null;
            if (!loc || loc.fieldName !== 'battlefield') return 'Requires one target artifact or enchantment.';
            const b = getCardBehavior(getMtgDsl(), loc.entity as MtgCardInstance);
            return b.types.includes('artifact') || b.types.includes('enchantment')
                ? true : `'${(loc.entity as MtgCardInstance).name}' is not an artifact or enchantment.`;
        },
        resolveEffect: (state, _instance, _c, targets) =>
            targets[0] ? destroyPermanent(state, targets[0]) : [],
    },
};
