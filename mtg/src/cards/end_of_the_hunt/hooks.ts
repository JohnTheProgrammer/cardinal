/** Bespoke hooks for end_of_the_hunt (data half in card.json): the edict
 *  family's "their choice" shape, restricted to the greatest-MV tier — the
 *  victim picks WHICH max-MV creature/planeswalker goes, but never a lesser
 *  one. Exile, not sacrifice, so no CREATURE_DIED path. */
import { getCardBehavior } from '@cardinal/engine/engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, choiceTemplateId } from '../../types.js';
import { manaValue, postChoice } from '../../utils.js';
import { moveEntity } from '../../writes.js';

const maxMvTier = (state: Parameters<NonNullable<MtgCardDef['resolveEffect']>>[0], pid: string): MtgCardInstance[] => {
    const pool = (state.fields.battlefield[pid] || []).filter(c => {
        const b = getCardBehavior(getMtgDsl(), c);
        return b.types.includes('creature') || b.types.includes('planeswalker');
    });
    const max = Math.max(...pool.map(c => manaValue(getCardBehavior(getMtgDsl(), c))));
    return pool.filter(c => manaValue(getCardBehavior(getMtgDsl(), c)) === max);
};

export const validateTargets: NonNullable<MtgCardDef['validateTargets']> = (state, targets, casterId) =>
    targets.length === 1 && state.players.includes(targets[0]!) && targets[0] !== casterId
        ? true : 'Requires one target opponent.';

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, instance, _c, targets) => {
    const victim = targets[0];
    if (!victim || !state.players.includes(victim)) return [];
    if (maxMvTier(state, victim).length === 0) return [];
    return postChoice(state, choiceTemplateId('end_of_the_hunt', 'cull'), victim, {}, instance.id);
};

export const choices: NonNullable<MtgCardDef['choices']> = {
    cull: {
        name: 'End of the Hunt: exile your greatest-mana-value creature or planeswalker',
        validateAnswer: (state, _choice, answer, chooserId) => {
            const e = (answer as { exile?: unknown })?.exile;
            const tier = maxMvTier(state, chooserId);
            if (tier.length === 0) return e == null ? true : 'Nothing to exile.';
            return typeof e === 'string' && tier.some(c => c.id === e)
                ? true : 'Must exile a creature or planeswalker with the greatest mana value among yours.';
        },
        enumerateAnswers: (state, _choice, chooserId) => {
            const tier = maxMvTier(state, chooserId);
            return tier.length === 0 ? [{}] : tier.map(c => ({ exile: c.id }));
        },
        resolveChoice: (state, _choice, answer, chooserId) => {
            const e = (answer as { exile?: string })?.exile;
            const perm = e ? (state.fields.battlefield[chooserId] || []).find(c => c.id === e) : undefined;
            return perm ? [moveEntity({ entityId: perm.id, toField: 'exile', toPlayerId: (perm.owner as string | undefined) ?? chooserId })] : [];
        },
    },
};
