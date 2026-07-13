/** Bespoke hooks for lotus_field (data half in card.json): the ETB "sacrifice
 *  two lands" — your own pick over your OTHER lands (the emrakul annihilate
 *  pickN shape, exactly min(2, controlled)). */
import { findEntity, getCardBehavior } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { enumerateIdCombinations, postChoice } from '../../utils.js';
import { moveEntity } from '../../writes.js';

const otherLands = (state: Parameters<NonNullable<MtgCardDef['resolveEffect']>>[0], pid: string, selfId: string) =>
    (state.fields.battlefield[pid] || []).filter(c =>
        c.id !== selfId && getCardBehavior(getMtgDsl(), c).types.includes('land'));

export const triggers: NonNullable<MtgCardDef['triggers']> = {
    bloom_toll: {
        on: 'PERMANENT_ENTERED',
        handle: (state, self, action, index) => {
            if (action.payload?.entityId !== self.id) return [];
            const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
            if (!controller) return [];
            if (otherLands(state, controller, self.id).length === 0) return [];
            return postChoice(state, choiceTemplateId('lotus_field', 'toll'), controller, { source: self.id }, index);
        },
    },
};

export const choices: NonNullable<MtgCardDef['choices']> = {
    toll: {
        name: 'Lotus Field: sacrifice two lands',
        validateAnswer: (state, choice, answer, chooserId) => {
            const s = (answer as { sacrifice?: unknown })?.sacrifice;
            const pool = otherLands(state, chooserId, choice.counters!.source as string);
            const need = Math.min(2, pool.length);
            if (!Array.isArray(s) || s.some(x => typeof x !== 'string') || new Set(s).size !== s.length
                || s.length !== need) return `Sacrifice exactly ${need} land(s).`;
            return (s as string[]).every(id => pool.some(c => c.id === id))
                ? true : 'Every sacrifice must be another land you control.';
        },
        enumerateAnswers: (state, choice, chooserId) => {
            const ids = otherLands(state, chooserId, choice.counters!.source as string).map(c => c.id);
            return enumerateIdCombinations(ids, Math.min(2, ids.length), 25).map(sacrifice => ({ sacrifice }));
        },
        resolveChoice: (state, _choice, answer, chooserId) => {
            const actions: GameAction[] = [];
            for (const id of (answer as { sacrifice: string[] }).sacrifice) {
                const perm = (state.fields.battlefield[chooserId] || []).find(c => c.id === id);
                if (perm) actions.push(moveEntity({ entityId: id, toField: 'graveyard', toPlayerId: (perm.owner as string | undefined) ?? chooserId }));
            }
            return actions;
        },
    },
};
