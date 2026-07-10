import { modifyEntityCounter } from '../../../../engine/index.js';
import { MtgCardDef } from '../../types.js';
import { enterBattlefield } from '../../utils.js';

/**
         * Pentad Prism — {2} artifact with Sunburst. Reuses the EXISTING
         * `tracksColorsSpent` machinery (Converge): CAST_SPELL stamps
         * `colorsSpent` (distinct WUBRG among the mana actually spent — generic
         * paid with colored mana counts) on the resolving instance, and a
         * per-card `resolveSpell` places that many CHARGE counters as it enters
         * (overriding the artifact cardType's plain enterBattlefield). Its mana
         * ability — "Remove a charge counter: Add one mana of any color" — is
         * the Birds-of-Paradise 5-key shape (w/u/b/r/g) on the NEW `removeCounter`
         * mana-ability cost, `noTap` (removing the counter, not tapping, is the
         * cost). Never auto-planned (spends a stored resource).
         */
export const pentad_prism = {
            id: 'pentad_prism', name: 'Pentad Prism', types: ['artifact'], manaCost: '2',
            text: 'Sunburst (This artifact enters with a charge counter on it for each color of mana spent to cast it.)\nRemove a charge counter from Pentad Prism: Add one mana of any color.',
            tracksColorsSpent: true,
            resolveSpell: (state, instance, controllerId, _targets) => {
                const charges = (instance.counters?.colorsSpent as number | undefined) ?? 0;
                return [
                    ...enterBattlefield(state, instance, controllerId),
                    ...(charges > 0
                        ? [modifyEntityCounter({ entityId: instance.id, counterKey: 'charge', operation: 'set', value: charges })]
                        : []),
                ];
            },
            manaAbilities: {
                w: { produces: 'W', noTap: true, removeCounter: { counterKey: 'charge', count: 1 } },
                u: { produces: 'U', noTap: true, removeCounter: { counterKey: 'charge', count: 1 } },
                b: { produces: 'B', noTap: true, removeCounter: { counterKey: 'charge', count: 1 } },
                r: { produces: 'R', noTap: true, removeCounter: { counterKey: 'charge', count: 1 } },
                g: { produces: 'G', noTap: true, removeCounter: { counterKey: 'charge', count: 1 } },
            },
        } satisfies MtgCardDef;
