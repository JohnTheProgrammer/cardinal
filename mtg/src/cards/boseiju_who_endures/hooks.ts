/** Bespoke hooks for boseiju_who_endures — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, getCardBehavior } from '@cardinal/engine/engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { destroyPermanent, postLibrarySearch, reduceGeneric } from '../../utils.js';

export const channel: NonNullable<MtgCardDef['channel']> = {
                cost: (state, controllerId) => reduceGeneric('1G',
                    (state.fields.battlefield[controllerId] || []).filter(c => {
                        const b = getCardBehavior(getMtgDsl(), c);
                        return b.types.includes('creature') && (b.supertypes ?? []).includes('Legendary');
                    }).length),
                name: 'Boseiju: destroy artifact/enchantment/nonbasic land',
                validateTargets: (state, targets, casterId) => {
                    const loc = targets.length === 1 ? findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!) : null;
                    if (!loc || loc.fieldName !== 'battlefield' || loc.playerId === casterId) {
                        return 'Requires one target artifact, enchantment, or nonbasic land an opponent controls.';
                    }
                    const b = getCardBehavior(getMtgDsl(), loc.entity as MtgCardInstance);
                    const ok = b.types.includes('artifact') || b.types.includes('enchantment')
                        || (b.types.includes('land') && !(b.supertypes ?? []).includes('Basic'));
                    return ok ? true : `'${(loc.entity as MtgCardInstance).name}' is not a legal Boseiju target.`;
                },
                resolveEffect: (state, instance, _controllerId, targets) => {
                    const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!)!;
                    const victim = loc.playerId!;
                    return [
                        ...destroyPermanent(state, targets[0]!),
                        // Compensation: THEIR restricted basic-type search
                        // (decline arm built in — "may").
                        ...postLibrarySearch(state, 'fetch_land_search', victim, {
                            subtypes: JSON.stringify(['Plains', 'Island', 'Swamp', 'Mountain', 'Forest']),
                            source: (instance.counters?.source as string | undefined) ?? instance.id,
                        }, targets[0]!),
                    ];
                },
            };
