/** Bespoke hooks for monstrous_rage — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { MtgCardDef } from '../../types.js';
import { mintAttachedToken, registerModifier } from '../../utils.js';

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, instance, controllerId, targets) => {
                const t = targets[0]!;
                return [
                    ...registerModifier(state, { key: 'rage_pump', sourceTemplateId: 'monstrous_rage', sourceInstanceId: instance.id, targetId: t }),
                    ...mintAttachedToken(state, 'monster_role', controllerId, t),
                ];
            };

export const modifiers: NonNullable<MtgCardDef['modifiers']> = {
                rage_pump: { calculatePower: (base) => base + 2, untilEndOfTurn: true },
            };
