/** Bespoke hooks for graveyard_trespasser (data half in card.json) — the
 *  territorial_kavu "up to one from a graveyard" pick on both an ETB and an
 *  attack trigger. DIVERGENCE: daybound is inert — the pool has no day/night
 *  machinery, so the Graveyard Glutton night face is unimplemented. */
import { findEntity, getCardBehavior } from '@cardinal/engine/engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { expireSourceNotOnBattlefield, gainLife, postChoice } from '../../utils.js';
import { modifyCounter, moveEntity } from '../../writes.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
    trespass_enter: {
        on: 'PERMANENT_ENTERED',
        isExpired: expireSourceNotOnBattlefield,
        handle: (state, self, action, index) => {
            if (action.payload?.entityId !== self.id) return [];
            const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
            if (!controller) return [];
            if (!state.players.some(p => (state.fields.graveyard[p] || []).length > 0)) return [];
            return postChoice(state, choiceTemplateId('graveyard_trespasser', 'plunder'), controller, {}, index);
        },
    },
    trespass_attack: {
        on: 'DECLARE_ATTACKERS',
        isExpired: expireSourceNotOnBattlefield,
        handle: (state, self, action, index) => {
            if (!((action.payload?.attackerIds as string[] | undefined) ?? []).includes(self.id)) return [];
            const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
            if (!controller) return [];
            if (!state.players.some(p => (state.fields.graveyard[p] || []).length > 0)) return [];
            return postChoice(state, choiceTemplateId('graveyard_trespasser', 'plunder'), controller, {}, index);
        },
    },
};

export const choices: NonNullable<MtgCardDef['choices']> = {
    plunder: {
        name: 'Graveyard Trespasser: exile up to one card from a graveyard',
        validateAnswer: (state, _choice, answer) => {
            const c = (answer as { card?: unknown })?.card;
            if (c == null) return true; // "up to one" — may exile none
            return typeof c === 'string'
                && state.players.some(p => (state.fields.graveyard[p] || []).some(x => x.id === c))
                ? true : `'${String(c)}' is not a card in a graveyard.`;
        },
        enumerateAnswers: (state) => {
            const out: unknown[] = [{}];
            for (const pid of state.players) {
                for (const c of state.fields.graveyard[pid] || []) out.push({ card: c.id });
            }
            return out;
        },
        resolveChoice: (state, _choice, answer, chooserId) => {
            const c = (answer as { card?: string })?.card;
            if (!c) return [];
            const owner = state.players.find(p => (state.fields.graveyard[p] || []).some(x => x.id === c));
            if (!owner) return [];
            const card = (state.fields.graveyard[owner] || []).find(x => x.id === c)!;
            const isCreature = getCardBehavior(getMtgDsl(), card).types.includes('creature');
            const opponent = state.players.find(p => p !== chooserId);
            return [
                moveEntity({ entityId: c, toField: 'exile', toPlayerId: owner }),
                ...(isCreature && opponent
                    ? [modifyCounter({ counterId: 'health', playerId: opponent, operation: 'add', value: -1 }),
                       ...gainLife(state, chooserId, 1)]
                    : []),
            ];
        },
    },
};
