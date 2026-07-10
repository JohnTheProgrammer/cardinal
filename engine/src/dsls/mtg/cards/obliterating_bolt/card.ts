import { MtgCardDef } from '../../types.js';
import { exileOnDeathEffect, targetCreatureOrPlaneswalker } from '../../utils.js';

/**
         * Obliterating Bolt — PRINTED TEXT COMPLETE: "deals 4 damage to target
         * creature or planeswalker. If that creature or planeswalker would die
         * this turn, exile it instead." The player stand-in is GONE — the last
         * deliberate targeting deviation in the pool, removed the day
         * planeswalkers arrived. The rider marks either permanent type; the
         * death SBAs (lethal damage AND zero loyalty) both route through it.
         */
export const obliterating_bolt = {
            id: 'obliterating_bolt', name: 'Obliterating Bolt', types: ['sorcery'], manaCost: '1R',
            text: 'Obliterating Bolt deals 4 damage to target creature or planeswalker. If that creature or planeswalker would die this turn, exile it instead.',
            validateTargets: targetCreatureOrPlaneswalker,
            resolveEffect: (state, instance, _controller, targets) => [
                { type: 'DAMAGE_TARGET', payload: { targetId: targets[0]!, amount: 4, sourceId: instance.id } },
                // The rider is a REPLACEMENT effect (MTG_REPLACEMENTS'
                // exile_on_death) — the death SBAs emit plain graveyard
                // deaths and the replaceAction hook rewrites this target's.
                ...exileOnDeathEffect(state, { instanceId: instance.id, templateId: instance.entityId }, targets[0]!),
            ],
        } satisfies MtgCardDef;
