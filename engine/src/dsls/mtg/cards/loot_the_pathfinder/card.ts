import { MtgCardDef } from '../../types.js';
import { targetCreatureOrPlayer } from '../../utils.js';

export const loot_the_pathfinder = {
            id: 'loot_the_pathfinder', name: 'Loot, the Pathfinder', types: ['creature'], manaCost: '2GUR',
            text: 'Double strike, vigilance, haste. Exhaust — {G}, {T}: Add three mana of any one color. Exhaust — {U}, {T}: Draw three cards. Exhaust — {R}, {T}: Loot deals 3 damage to any target.',
            supertypes: ['Legendary'], subtypes: ['Beast', 'Noble'], power: 2, toughness: 4,
            doubleStrike: true, vigilance: true, haste: true,
            abilities: {
                insight: {
                    name: 'Loot (exhaust): draw three cards', manaCost: 'U', tapCost: true, exhaust: true,
                    resolveEffect: (_state, _i, controllerId, _t) => [
                        { type: 'DRAW_CARD', payload: { playerId: controllerId, count: 3 } },
                    ],
                },
                blast: {
                    name: 'Loot (exhaust): 3 damage to any target', manaCost: 'R', tapCost: true, exhaust: true,
                    validateTargets: targetCreatureOrPlayer,
                    resolveEffect: (_state, instance, _c, targets) => [
                        { type: 'DAMAGE_TARGET', payload: { targetId: targets[0]!, amount: 3, sourceId: instance.counters?.source } },
                    ],
                },
            },
            // Exhaust mana ability (no stack — CR 605): five per-color modes,
            // each {G}, {T}, once ever (shared 'surge' exhaust latch).
            manaAbilities: {
                surge_w: { produces: 'WWW', manaCost: 'G', exhaustGroup: 'surge' },
                surge_u: { produces: 'UUU', manaCost: 'G', exhaustGroup: 'surge' },
                surge_b: { produces: 'BBB', manaCost: 'G', exhaustGroup: 'surge' },
                surge_r: { produces: 'RRR', manaCost: 'G', exhaustGroup: 'surge' },
                surge_g: { produces: 'GGG', manaCost: 'G', exhaustGroup: 'surge' },
            },
        } satisfies MtgCardDef;
