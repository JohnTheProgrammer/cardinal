/** Bespoke hooks for obliterating_bolt — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { MtgCardDef } from '../../types.js';
import { exileOnDeathEffect } from '../../utils.js';

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, instance, _controller, targets) => [
                { type: 'DAMAGE_TARGET', payload: { targetId: targets[0]!, amount: 4, sourceId: instance.id } },
                // The rider is a REPLACEMENT effect (MTG_REPLACEMENTS'
                // exile_on_death) — the death SBAs emit plain graveyard
                // deaths and the replaceAction hook rewrites this target's.
                ...exileOnDeathEffect(state, { instanceId: instance.id, templateId: instance.entityId }, targets[0]!),
            ];
