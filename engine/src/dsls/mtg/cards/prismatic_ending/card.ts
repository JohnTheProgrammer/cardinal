import { findEntity, getCardBehavior } from '../../../../engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { currentTypes, manaValue } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const prismatic_ending = {
            id: 'prismatic_ending', name: 'Prismatic Ending', types: ['sorcery'], manaCost: 'XW',
            text: 'Converge — Exile target nonland permanent if its mana value is less than or equal to the number of colors of mana spent to cast this spell.',
            tracksColorsSpent: true,
            validateTargets: (state, targets) => {
                const loc = targets.length === 1 ? findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!) : null;
                return loc && loc.fieldName === 'battlefield' && !currentTypes(state, loc.entity as MtgCardInstance).includes('land')
                    ? true : 'Target a nonland permanent.';
            },
            resolveEffect: (state, instance, _c, targets) => {
                const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!);
                if (!loc || loc.fieldName !== 'battlefield') return [];
                const perm = loc.entity as MtgCardInstance;
                const colors = (instance.counters?.colorsSpent as number | undefined) ?? 0;
                return manaValue(getCardBehavior(getMtgDsl(), perm)) <= colors
                    ? [moveEntity({ entityId: perm.id, toField: 'exile', toPlayerId: (perm.owner as string | undefined) ?? loc.playerId! })]
                    : [];
            },
        } satisfies MtgCardDef;
