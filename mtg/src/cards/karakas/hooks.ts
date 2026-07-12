/** Bespoke hooks for karakas — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { findEntity, getCardBehavior } from '@cardinal/engine/engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { moveEntity } from '../../writes.js';

export const abilities: NonNullable<MtgCardDef['abilities']> = {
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
            };
