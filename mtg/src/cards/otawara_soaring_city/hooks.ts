/** Bespoke hooks for otawara_soaring_city — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, getCardBehavior } from '@cardinal/engine/engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { reduceGeneric } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const channel: NonNullable<MtgCardDef['channel']> = {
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
            };
