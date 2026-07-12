/** Bespoke hooks for haywire_mite — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { currentTypes, gainLife } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const handleDeath: NonNullable<MtgCardDef['handleDeath']> = (state, instance) => gainLife(state, findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, instance.id)?.playerId ?? (instance.owner as string), 2);

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                disarm: {
                    name: 'Haywire Mite: exile target noncreature artifact or enchantment',
                    manaCost: 'G', sacrificeSourceCost: true,
                    validateTargets: (state, targets) => {
                        const loc = targets.length === 1 ? findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!) : null;
                        if (!loc || loc.fieldName !== 'battlefield') return 'Target a noncreature artifact or enchantment.';
                        const t = currentTypes(state, loc.entity as MtgCardInstance);
                        return (t.includes('artifact') || t.includes('enchantment')) && !t.includes('creature')
                            ? true : 'Target a noncreature artifact or enchantment.';
                    },
                    resolveEffect: (state, _i, _c, targets) => {
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!);
                        if (!loc || loc.fieldName !== 'battlefield') return [];
                        const perm = loc.entity as MtgCardInstance;
                        return [moveEntity({ entityId: perm.id, toField: 'exile', toPlayerId: (perm.owner as string | undefined) ?? loc.playerId! })];
                    },
                },
            };
