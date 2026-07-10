import { findEntity } from '../../../../engine/index.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { chosenOptions, currentTypes } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const tear_asunder = {
            id: 'tear_asunder', name: 'Tear Asunder', types: ['instant'], manaCost: '1G',
            text: 'Kicker {1}{B}. Exile target artifact or enchantment. If this spell was kicked, exile target nonland permanent instead.',
            optionalCosts: { options: { kicked: { cost: '1B', name: 'Kicker {1}{B}' } } },
            validateTargets: (state, targets, _caster, self) => {
                const loc = targets.length === 1 ? findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!) : null;
                if (!loc || loc.fieldName !== 'battlefield') return 'Requires one battlefield target.';
                const t = currentTypes(state, loc.entity as MtgCardInstance);
                void self;
                // Un-kicked legality is checked at resolution too; announce
                // permissively for kicked casts (nonland), strictly otherwise.
                return !t.includes('land') ? true : 'Target a nonland permanent.';
            },
            resolveEffect: (state, instance, _c, targets) => {
                const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!);
                if (!loc || loc.fieldName !== 'battlefield') return [];
                const perm = loc.entity as MtgCardInstance;
                const t = currentTypes(state, perm);
                const kicked = chosenOptions(instance).includes('kicked');
                if (!kicked && !t.includes('artifact') && !t.includes('enchantment')) return [];
                return [moveEntity({ entityId: perm.id, toField: 'exile', toPlayerId: (perm.owner as string | undefined) ?? loc.playerId! })];
            },
        } satisfies MtgCardDef;
