/** Bespoke hooks for ghost_vacuum (data half in card.json): the tap-exile
 *  stamps vacuumedBy provenance; the sacrifice returns every stamped
 *  creature card under YOUR control with a permanent spiritform modifier
 *  (rows anchored to the CREATURES — they must survive the vacuum's own
 *  sacrifice). */
import { findEntity, getCardBehavior } from '@cardinal/engine/engine/index.js';
import { modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { enterBattlefield, registerModifier, sorcerySpeed } from '../../utils.js';

export const abilities: NonNullable<MtgCardDef['abilities']> = {
    suck: {
        name: 'Ghost Vacuum: exile target card from a graveyard', tapCost: true,
        targetArity: { min: 1, max: 1 },
        validateTargets: (state, targets) => {
            const loc = targets.length === 1 ? findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!) : null;
            return loc && loc.fieldName === 'graveyard' ? true : 'Requires one target card in a graveyard.';
        },
        resolveEffect: (state, instance, _c, targets) => {
            const t = targets[0];
            const loc = t ? findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t) : null;
            if (!t || !loc || loc.fieldName !== 'graveyard') return [];
            const owner = ((loc.entity as MtgCardInstance).owner as string | undefined) ?? loc.playerId!;
            return [
                modifyEntityCounter({ entityId: t, counterKey: 'vacuumedBy', operation: 'set', value: instance.counters!.source as string }),
                { type: 'MOVE_ENTITY', payload: { entityId: t, toField: 'exile', toPlayerId: owner } },
            ];
        },
    },
    release: {
        name: 'Ghost Vacuum: sacrifice — release the captured spirits', manaCost: '6',
        tapCost: true, sacrificeSourceCost: true,
        activationCondition: (state, source) =>
            sorcerySpeed(state, source as never, findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, source.id)!.playerId!),
        resolveEffect: (state, instance, controllerId, _targets) => {
            const source = instance.counters!.source as string;
            const actions: GameAction[] = [];
            for (const pid of state.players) {
                for (const card of state.fields.exile[pid] || []) {
                    if (card.counters?.vacuumedBy !== source) continue;
                    if (!getCardBehavior(getMtgDsl(), card).types.includes('creature')) continue;
                    actions.push(...enterBattlefield(state, card, controllerId));
                    actions.push(...registerModifier(state, { key: 'spiritform', sourceTemplateId: 'ghost_vacuum', sourceInstanceId: card.id, targetId: card.id }));
                }
            }
            return actions;
        },
    },
};

export const modifiers: NonNullable<MtgCardDef['modifiers']> = {
    spiritform: {
        layer: '7b',
        modifySubtypes: (subtypes) => subtypes.includes('Spirit') ? subtypes : [...subtypes, 'Spirit'],
        calculatePower: () => 1,
        calculateToughness: () => 1,
        grantKeywords: ['flying'],
    },
};
