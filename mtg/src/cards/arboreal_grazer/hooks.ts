/** Bespoke hooks for arboreal_grazer (data half in card.json) — the uro
 *  may-put-a-land choice, with the grazer's "tapped" rider on the entry. */
import { findEntity, getCardBehavior, modifyEntityCounter } from '@cardinal/engine/engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { enterBattlefield, postChoice } from '../../utils.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
    graze: {
        on: 'PERMANENT_ENTERED',
        handle: (state, self, action, index) => {
            if (action.payload?.entityId !== self.id) return [];
            const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
            if (!controller) return [];
            if (!(state.fields.hand[controller] || []).some(c => getCardBehavior(getMtgDsl(), c).types.includes('land'))) return [];
            return postChoice(state, choiceTemplateId('arboreal_grazer', 'graze'), controller, {}, index);
        },
    },
};

export const choices: NonNullable<MtgCardDef['choices']> = {
    graze: {
        name: 'Arboreal Grazer: put a land from your hand onto the battlefield tapped? (or decline)',
        validateAnswer: (state, _choice, answer, chooserId) => {
            const t = (answer as { land?: unknown })?.land;
            if (t == null) return true; // "may"
            const card = typeof t === 'string' ? (state.fields.hand[chooserId] || []).find(c => c.id === t) : undefined;
            return card && getCardBehavior(getMtgDsl(), card).types.includes('land')
                ? true : 'Answer must be { land: <a land card in your hand> } or {}.';
        },
        enumerateAnswers: (state, _choice, chooserId) => {
            const out: unknown[] = [{}];
            for (const c of state.fields.hand[chooserId] || []) {
                if (getCardBehavior(getMtgDsl(), c).types.includes('land')) out.push({ land: c.id });
            }
            return out;
        },
        resolveChoice: (state, _choice, answer, chooserId) => {
            const t = (answer as { land?: string })?.land;
            const card = t ? (state.fields.hand[chooserId] || []).find(c => c.id === t) : undefined;
            return card ? [
                ...enterBattlefield(state, card, chooserId),
                modifyEntityCounter({ entityId: card.id, counterKey: 'tapped', operation: 'set', value: true }),
            ] : [];
        },
    },
};
