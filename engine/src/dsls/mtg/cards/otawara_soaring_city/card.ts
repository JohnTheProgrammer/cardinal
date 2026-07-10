import { findEntity, getCardBehavior } from '../../../../engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { reduceGeneric } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const otawara_soaring_city = {
            id: 'otawara_soaring_city', name: 'Otawara, Soaring City', types: ['land'], supertypes: ['Legendary'],
            text: "{T}: Add {U}. Channel — {3}{U}, Discard Otawara, Soaring City: Return target artifact, creature, enchantment, or planeswalker to its owner's hand. This ability costs {1} less to activate for each legendary creature you control.",
            manaAbilities: { u: { produces: 'U' } },
            channel: {
                cost: (state, controllerId) => reduceGeneric('3U',
                    (state.fields.battlefield[controllerId] || []).filter(c => {
                        const b = getCardBehavior(getMtgDsl(), c);
                        return b.types.includes('creature') && (b.supertypes ?? []).includes('Legendary');
                    }).length),
                name: 'Otawara: bounce artifact/creature/enchantment/planeswalker',
                validateTargets: (state, targets) => {
                    const loc = targets.length === 1 ? findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!) : null;
                    if (!loc || loc.fieldName !== 'battlefield') return 'Requires one target artifact, creature, enchantment, or planeswalker.';
                    const b = getCardBehavior(getMtgDsl(), loc.entity as MtgCardInstance);
                    const ok = ['artifact', 'creature', 'enchantment', 'planeswalker'].some(t => b.types.includes(t));
                    return ok ? true : `'${(loc.entity as MtgCardInstance).name}' is not a legal Otawara target.`;
                },
                resolveEffect: (state, _instance, _controllerId, targets) => {
                    const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!)!;
                    const perm = loc.entity as MtgCardInstance;
                    return [moveEntity({ entityId: perm.id, toField: 'hand', toPlayerId: (perm.owner as string | undefined) ?? loc.playerId! })];
                },
            },
        } satisfies MtgCardDef;
