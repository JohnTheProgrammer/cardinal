import { findEntity } from '../../../../engine/index.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields } from '../../types.js';
import { chosenMethod, currentTypes, exileOnDeathEffect, isCreatureNow } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const suplex = {
            id: 'suplex', name: 'Suplex', types: ['sorcery'], manaCost: '1R',
            text: 'Choose one — Suplex deals 3 damage to target creature. If that creature would die this turn, exile it instead. • Exile target artifact.',
            requiresMethod: true,
            alternateCosts: {
                slam: { name: '3 damage (exile if it would die)', cost: { mana: '1R' } },
                toss: { name: 'Exile target artifact', cost: { mana: '1R' } },
            },
            validateTargets: (state, targets, _caster, self) => {
                const loc = targets.length === 1 ? findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!) : null;
                if (!loc || loc.fieldName !== 'battlefield') return 'Requires one battlefield target.';
                if (self?.method === 'toss') {
                    return currentTypes(state, loc.entity as MtgCardInstance).includes('artifact')
                        ? true : 'Target an artifact.';
                }
                return isCreatureNow(state, loc.entity as MtgCardInstance) ? true : 'Target a creature.';
            },
            resolveEffect: (state, instance, _c, targets) => {
                if (chosenMethod(instance) === 'toss') {
                    const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!);
                    if (!loc || loc.fieldName !== 'battlefield') return [];
                    const perm = loc.entity as MtgCardInstance;
                    return [moveEntity({ entityId: perm.id, toField: 'exile', toPlayerId: (perm.owner as string | undefined) ?? loc.playerId! })];
                }
                return [
                    { type: 'DAMAGE_TARGET', payload: { targetId: targets[0]!, amount: 3, sourceId: instance.id } },
                    ...exileOnDeathEffect(state, { instanceId: instance.id, templateId: instance.entityId }, targets[0]!),
                ];
            },
        } satisfies MtgCardDef;
