/** Bespoke hooks for firebending_lesson (data half in card.json). Kicker {4}
 *  rides the multikicker machinery (announced as payload.x, read back from
 *  counters.x — the everflowing_chalice idiom). DIVERGENCE: multikicker
 *  permits x>1 (overpaying changes nothing past kicked). */
import { MtgCardDef } from '../../types.js';

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (_state, instance, _c, targets) => {
    if (!targets[0]) return [];
    const kicked = ((instance.counters?.x as number | undefined) ?? 0) > 0;
    return [{ type: 'DAMAGE_TARGET', payload: { targetId: targets[0], amount: kicked ? 5 : 2, sourceId: instance.id } }];
};
