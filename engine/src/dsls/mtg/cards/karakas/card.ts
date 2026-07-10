import { findEntity, getCardBehavior } from '../../../../engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { moveEntity } from '../../writes.js';

export const karakas = {
            id: 'karakas', name: 'Karakas', types: ['land'], supertypes: ['Legendary'],
            text: '{T}: Add {W}. {T}: Return target legendary creature to its owner\'s hand.',
            manaAbilities: { w: { produces: 'W' } },
            abilities: {
                bounce: {
                    name: 'Karakas: return target legendary creature to its owner\'s hand',
                    text: '{T}: Return target legendary creature to its owner\'s hand.',
                    tapCost: true,
                    validateTargets: (state, targets) => {
                        if (targets.length !== 1) return 'Requires exactly one target legendary creature.';
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!);
                        if (!loc || loc.fieldName !== 'battlefield') return `'${targets[0]}' is not on the battlefield.`;
                        const b = getCardBehavior(getMtgDsl(), loc.entity as MtgCardInstance);
                        if (!b.types.includes('creature') || !(b.supertypes ?? []).includes('Legendary')) {
                            return `'${(loc.entity as MtgCardInstance).name}' is not a legendary creature.`;
                        }
                        return true;
                    },
                    resolveEffect: (state, _instance, _c, targets) => {
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!)!;
                        const perm = loc.entity as MtgCardInstance;
                        return [moveEntity({ entityId: perm.id, toField: 'hand', toPlayerId: (perm.owner as string | undefined) ?? loc.playerId! })];
                    },
                },
            },
        } satisfies MtgCardDef;
