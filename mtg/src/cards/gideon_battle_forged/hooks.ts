/** Bespoke hooks for gideon_battle_forged (Kytheon's back face) — the
 *  jace_telepath_unbound loyalty-ability shape. DIVERGENCE on +2: "attacks
 *  GIDEON if able": the grantable mustAttack keyword + a forcedAttackTarget
 *  rider on the row (declare_attackers enforces the objective —
 *  SOMETHING if able) — attack-target forcing has no machinery yet; text
 *  states implemented behavior. */
import { addEffect, addModifier, findEntity } from '@cardinal/engine/engine/index.js';
import { mintFromSeq } from '@cardinal/engine/dsls/shared.js';
import { modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { isCreatureNow, registerModifier } from '../../utils.js';

export const abilities: NonNullable<MtgCardDef['abilities']> = {
    taunt: {
        name: 'Gideon +2: up to one opposing creature must attack next turn if able', loyaltyCost: 2,
        validateTargets: (state, targets, casterId) => {
            if (targets.length === 0) return true; // "up to one"
            const loc = targets.length === 1 ? findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!) : null;
            return loc && loc.fieldName === 'battlefield' && loc.playerId !== casterId
                && isCreatureNow(state, loc.entity as MtgCardInstance)
                ? true : "Up to one target creature an opponent controls.";
        },
        resolveEffect: (state, instance, _c, targets) => {
            if (!targets[0] || !findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0])) return [];
            const { base: seq, bump } = mintFromSeq(state);
            // "attacks GIDEON … if able" — the row carries the forced attack
            // objective; declare_attackers enforces it while Gideon remains
            // attackable (CR 508.1d: an impossible requirement is ignored).
            const gideonId = (instance.counters?.source as string | undefined) ?? '';
            return [bump, addModifier({ modifier: {
                instanceId: `taunt_${targets[0]}_${seq}`,
                sourceInstanceId: targets[0], sourceTemplateId: 'gideon_battle_forged',
                modifierKey: 'taunted', layer: 0, targetId: targets[0],
                counters: { expiresAfterTurn: state.turnState.turnNumber + 1, forcedAttackTarget: gideonId },
            } })];
        },
    },
    shield: {
        name: 'Gideon +1: target creature gains indestructible until your next turn; untap it', loyaltyCost: 1,
        validateTargets: (state, targets) => {
            const loc = targets.length === 1 ? findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!) : null;
            return loc && loc.fieldName === 'battlefield' && isCreatureNow(state, loc.entity as MtgCardInstance)
                ? true : 'Requires one target creature.';
        },
        resolveEffect: (state, _instance, _c, targets) => {
            if (!targets[0] || !findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0])) return [];
            const { base: seq, bump } = mintFromSeq(state);
            return [
                bump,
                addModifier({ modifier: {
                    instanceId: `gshield_${targets[0]}_${seq}`,
                    sourceInstanceId: targets[0], sourceTemplateId: 'gideon_battle_forged',
                    modifierKey: 'shielded', layer: 0, targetId: targets[0],
                    counters: { expiresAfterTurn: state.turnState.turnNumber + 1 },
                } }),
                modifyEntityCounter({ entityId: targets[0], counterKey: 'tapped', operation: 'set', value: false }),
            ];
        },
    },
    avatar: {
        name: 'Gideon 0: become a 4/4 indestructible creature; prevent all damage to him this turn', loyaltyCost: 0,
        resolveEffect: (state, instance, _c, _targets) => {
            const source = instance.counters!.source as string;
            if (findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, source)?.fieldName !== 'battlefield') return [];
            const { base: seq, bump } = mintFromSeq(state);
            return [
                ...registerModifier(state, { key: 'awakened', sourceTemplateId: 'gideon_battle_forged', sourceInstanceId: source, targetId: source }),
                bump,
                // "Prevent all damage that would be dealt to him this turn" —
                // a prevent_all_damage row (NOT protection_everything: he
                // stays targetable; only the damage is prevented).
                addEffect({ effect: {
                    instanceId: `gprevent_${source}_${seq}`,
                    sourceInstanceId: source, sourceTemplateId: 'gideon_battle_forged',
                    kind: 'permission', key: 'prevent_all_damage', order: 0, targetId: source,
                    counters: { untilEndOfTurn: true },
                } }),
            ];
        },
    },
};

export const modifiers: NonNullable<MtgCardDef['modifiers']> = {
    taunted: { grantKeywords: ['mustAttack'] },
    shielded: { grantKeywords: ['indestructible'] },
    awakened: {
        untilEndOfTurn: true, layer: '7b',
        modifyTypes: (types) => types.includes('creature') ? types : [...types, 'creature'],
        modifySubtypes: (subtypes) => [...subtypes, 'Human', 'Soldier'],
        calculatePower: () => 4,
        calculateToughness: () => 4,
        grantKeywords: ['indestructible'],
    },
};
