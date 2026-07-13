/** Bespoke hooks for grand_abolisher (data half in card.json) — the teferi
 *  prohibitCast shape plus the FIRST prohibitActivate consumer (the
 *  ACTIVATE_ABILITY guard's new veto consult). DIVERGENCE: mana abilities
 *  (ACTIVATE_MANA_ABILITY) are not consulted, so an opponent's artifact mana
 *  still works during your turn. */
import { findEntity } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { currentTypes } from '../../utils.js';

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
    // CR 109.2: an "artifact/creature/enchantment" exists only on the
    // battlefield — abilities activated from hand (channel, cycling, Spirit
    // Guide pitches) or the graveyard (unearth) are NOT locked.
    const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, source.id);
    if (!loc || loc.fieldName !== 'battlefield') return null;
    // EFFECTIVE types (an animated Mutavault is a creature; a plain land is
    // never locked).
    const types = currentTypes(state, source);
    return types.includes('artifact') || types.includes('creature') || types.includes('enchantment')
        ? "Grand Abolisher: opponents can't activate artifact, creature, or enchantment abilities during its controller's turn."
        : null;
};
