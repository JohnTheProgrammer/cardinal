/** Bespoke hooks for tear_asunder — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { chosenOptions, currentTypes } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const validateTargets: NonNullable<MtgCardDef['validateTargets']> = (state, targets, _caster, self) => {
                const loc = targets.length === 1 ? findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!) : null;
                if (!loc || loc.fieldName !== 'battlefield') return 'Requires one battlefield target.';
                const t = currentTypes(state, loc.entity as MtgCardInstance);
                void self;
                // Un-kicked legality is checked at resolution too; announce
                // permissively for kicked casts (nonland), strictly otherwise.
                return !t.includes('land') ? true : 'Target a nonland permanent.';
            };

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, instance, _c, targets) => {
                const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!);
                if (!loc || loc.fieldName !== 'battlefield') return [];
                const perm = loc.entity as MtgCardInstance;
                const t = currentTypes(state, perm);
                const kicked = chosenOptions(instance).includes('kicked');
                if (!kicked && !t.includes('artifact') && !t.includes('enchantment')) return [];
                return [moveEntity({ entityId: perm.id, toField: 'exile', toPlayerId: (perm.owner as string | undefined) ?? loc.playerId! })];
            };
