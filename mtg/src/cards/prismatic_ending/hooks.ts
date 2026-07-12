/** Bespoke hooks for prismatic_ending — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, getCardBehavior } from '@cardinal/engine/engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { currentTypes, manaValue } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const validateTargets: NonNullable<MtgCardDef['validateTargets']> = (state, targets) => {
                const loc = targets.length === 1 ? findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!) : null;
                return loc && loc.fieldName === 'battlefield' && !currentTypes(state, loc.entity as MtgCardInstance).includes('land')
                    ? true : 'Target a nonland permanent.';
            };

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, instance, _c, targets) => {
                const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!);
                if (!loc || loc.fieldName !== 'battlefield') return [];
                const perm = loc.entity as MtgCardInstance;
                const colors = (instance.counters?.colorsSpent as number | undefined) ?? 0;
                return manaValue(getCardBehavior(getMtgDsl(), perm)) <= colors
                    ? [moveEntity({ entityId: perm.id, toField: 'exile', toPlayerId: (perm.owner as string | undefined) ?? loc.playerId! })]
                    : [];
            };
