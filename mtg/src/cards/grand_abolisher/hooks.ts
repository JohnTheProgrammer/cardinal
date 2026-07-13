/** Bespoke hooks for grand_abolisher (data half in card.json) — the teferi
 *  prohibitCast shape plus the FIRST prohibitActivate consumer (the
 *  ACTIVATE_ABILITY guard's new veto consult). DIVERGENCE: mana abilities
 *  (ACTIVATE_MANA_ABILITY) are not consulted, so an opponent's artifact mana
 *  still works during your turn. */
import { findEntity, getCardBehavior } from '@cardinal/engine/engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';

const abolisherLock = (
    state: Parameters<NonNullable<MtgCardDef['prohibitCast']>>[0],
    actorId: string
): boolean => {
    const owner = state.players.find(p =>
        (state.fields.battlefield[p] || []).some(c =>
            c.entityId === 'grand_abolisher' && c.counters?.abilitiesLost !== true));
    return !!owner && actorId !== owner && state.turnState.activePlayerId === owner;
};

export const prohibitCast: NonNullable<MtgCardDef['prohibitCast']> = (state, casterId, _card) =>
    abolisherLock(state, casterId)
        ? "Grand Abolisher: opponents can't cast spells during its controller's turn." : null;

export const prohibitActivate: NonNullable<MtgCardDef['prohibitActivate']> = (state, actorId, source) => {
    if (!abolisherLock(state, actorId)) return null;
    const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, source.id);
    if (!loc || loc.fieldName !== 'battlefield') return null;
    const b = getCardBehavior(getMtgDsl(), source);
    return b.types.includes('artifact') || b.types.includes('creature') || b.types.includes('enchantment')
        ? "Grand Abolisher: opponents can't activate artifact, creature, or enchantment abilities during its controller's turn."
        : null;
};
