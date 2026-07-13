/** Bespoke hooks for nezahal_primal_tide (data half in card.json):
 *  no-max-hand as a permission ROW anchored to the source (Tamiyo's emblem
 *  key, swept when Nezahal leaves), the opponent-noncreature draw trigger,
 *  and the discard-3 self-blink on the flickerwisp delayed-return shape
 *  (returning TAPPED). */
import { addEffect, addTrigger, findEntity, getCardBehavior, modifyEntityCounter, removeEffect } from '@cardinal/engine/engine/index.js';
import { mintFromSeq } from '@cardinal/engine/dsls/shared.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { enterBattlefield, expireSourceNotOnBattlefield } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
    // "You have no maximum hand size" — the profts_eidetic_memory permission
    // row, source-anchored so the sweep clears it when Nezahal leaves.
    deep_knowledge: {
        on: 'PERMANENT_ENTERED',
        isExpired: expireSourceNotOnBattlefield,
        handle: (state, self, action, _index) => {
            if ((action.payload?.entityId as string | undefined) !== self.id) return [];
            const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
            if (!controller) return [];
            return [addEffect({ effect: {
                instanceId: `no_max_hand_${self.id}`,
                sourceInstanceId: self.id,
                sourceTemplateId: 'nezahal_primal_tide',
                kind: 'permission', key: 'no_max_hand', order: 0,
                targetId: controller,
            } })];
        },
    },
    tide_watch: {
        on: 'SPELL_CAST',
        isExpired: expireSourceNotOnBattlefield,
        handle: (state, self, action, _index) => {
            const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
            if (!controller || action.playerId === controller) return [];
            const castId = action.payload?.cardId as string | undefined;
            const cast = castId ? findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, castId) : null;
            if (!cast || getCardBehavior(getMtgDsl(), cast.entity as MtgCardInstance).types.includes('creature')) return [];
            return [{ type: 'DRAW_CARD', payload: { playerId: controller } }];
        },
    },
    resurface: {
        on: 'END_STEP_BEGAN',
        inherited: true,
        dynamicOnly: true,
        handle: (state, self, _action, _index) => {
            const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id);
            if (!loc || loc.fieldName !== 'exile') return [];
            const owner = ((self as MtgCardInstance).owner as string | undefined) ?? loc.playerId!;
            return [
                ...enterBattlefield(state, self as MtgCardInstance, owner),
                modifyEntityCounter({ entityId: self.id, counterKey: 'tapped', operation: 'set', value: true }),
                ...(state.effects ?? [])
                    .filter(e => e.kind === 'trigger' && e.key === 'resurface' && e.sourceInstanceId === self.id)
                    .map(e => removeEffect({ instanceId: e.instanceId })),
            ];
        },
    },
};

export const abilities: NonNullable<MtgCardDef['abilities']> = {
    submerge: {
        name: 'Nezahal: discard three cards — exile, return tapped at the next end step',
        costComponents: { discard: { count: 3 } },
        resolveEffect: (state, instance, _c, _targets) => {
            const source = instance.counters!.source as string;
            const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, source);
            if (!loc || loc.fieldName !== 'battlefield') return [];
            const perm = loc.entity as MtgCardInstance;
            const { base: seq, bump } = mintFromSeq(state);
            return [
                bump,
                moveEntity({ entityId: source, toField: 'exile', toPlayerId: (perm.owner as string | undefined) ?? loc.playerId! }),
                addTrigger({ trigger: {
                    instanceId: `resurface_${source}_${seq}`,
                    sourceInstanceId: source, sourceTemplateId: 'nezahal_primal_tide',
                    triggerKey: 'resurface', order: 0,
                } }),
            ];
        },
    },
};
