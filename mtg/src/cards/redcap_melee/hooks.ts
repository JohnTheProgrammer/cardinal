/** Bespoke hooks for redcap_melee (data half in card.json).
 *  Why hooks: the nonred rider — after the damage, a nonred victim costs the
 *  CASTER a land (own pick via an inline choice; no lands → no choice, the
 *  totality law). Sacrifice emission follows the emrakul annihilate reference. */
import { findEntity, getCardBehavior } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId, primaryType } from '../../types.js';
import { instanceColors, postChoice } from '../../utils.js';

const ownLands = (state: Parameters<NonNullable<MtgCardDef['resolveEffect']>>[0], pid: string) =>
    (state.fields.battlefield[pid] || []).filter(c => getCardBehavior(getMtgDsl(), c).types.includes('land'));

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, instance, controllerId, targets) => {
    const t = targets[0]!;
    const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
    if (!loc) return [];
    const actions: GameAction[] = [
        { type: 'DAMAGE_TARGET', payload: { targetId: t, amount: 4, sourceId: instance.counters?.source ?? instance.id } },
    ];
    const nonred = !instanceColors(loc.entity as MtgCardInstance).includes('R');
    if (nonred && ownLands(state, controllerId).length > 0) {
        actions.push(...postChoice(state, choiceTemplateId('redcap_melee', 'sacrifice_land'), controllerId, {}, instance.id));
    }
    return actions;
};

export const choices: NonNullable<MtgCardDef['choices']> = {
    sacrifice_land: {
        name: 'Redcap Melee: sacrifice a land',
        validateAnswer: (state, _choice, answer, chooserId) => {
            const sac = (answer as { sacrifice?: unknown })?.sacrifice;
            if (!Array.isArray(sac) || sac.length !== 1 || typeof sac[0] !== 'string') {
                return 'Answer must be { sacrifice: [<one land you control>] }.';
            }
            const lands = ownLands(state, chooserId);
            if (lands.length === 0) return true; // nothing to sacrifice — degenerate accept
            return lands.some(l => l.id === sac[0]) ? true : `'${sac[0]}' is not a land you control.`;
        },
        enumerateAnswers: (state, _choice, chooserId) =>
            ownLands(state, chooserId).map(l => ({ sacrifice: [l.id] })),
        resolveChoice: (state, _choice, answer, chooserId) => {
            const id = (answer as { sacrifice: string[] }).sacrifice[0]!;
            const perm = (state.fields.battlefield[chooserId] || []).find(c => c.id === id);
            if (!perm) return [];
            return [{ type: 'CREATURE_DIED', payload: {
                entityId: id, toZone: 'graveyard', controllerId: chooserId,
                permanentType: primaryType(getCardBehavior(getMtgDsl(), perm)),
            } } as GameAction];
        },
    },
};
