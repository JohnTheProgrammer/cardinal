/** Bespoke hooks for invasion_of_gobakhan (data half in card.json) — the
 *  pool's first BATTLE. The battle lifecycle (defense counters, attack lane,
 *  defeat → exile + cast the back face) is core machinery; this file is just
 *  the ETB, an elite_spellbinder clone (look at their hand, may exile a
 *  nonland; owner may play it, taxed {2} via costPenalty). */
import { concealEntity, findEntity, getCardBehavior, modifyEntityCounter, revealEntity } from '@cardinal/engine/engine/index.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { expireSourceNotOnBattlefield, postChoice } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const triggers: NonNullable<MtgCardDef['triggers']> = {
    storm_the_gates: {
        on: 'PERMANENT_ENTERED',
        isExpired: expireSourceNotOnBattlefield,
        handle: (state, self, action, index) => {
            if ((action.payload?.entityId as string | undefined) !== self.id) return [];
            const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)!.playerId!;
            const opp = state.players.find(p => p !== controller)!;
            if ((state.fields.hand[opp] || []).length === 0) return [];
            return [
                ...(state.fields.hand[opp] || []).map(c => revealEntity({ entityIds: [c.id], toPlayers: [controller] })),
                ...postChoice(state, choiceTemplateId('invasion_of_gobakhan', 'seize'), controller, { victim: opp }, index),
            ];
        },
    },
};

export const choices: NonNullable<MtgCardDef['choices']> = {
    seize: {
        name: "Invasion of Gobakhan: exile a nonland card from their hand? (or decline)",
        validateAnswer: (state, choice, answer, _chooserId) => {
            const t = (answer as { card?: unknown })?.card;
            if (t === null || t === undefined) return true; // "may"
            if (typeof t !== 'string') return 'Answer must be { card } or { card: null }.';
            const victim = choice.counters!.victim as string;
            const card = (state.fields.hand[victim] || []).find(c => c.id === t);
            if (!card) return `'${t}' is not in their hand.`;
            return !getCardBehavior(getMtgDsl(), card).types.includes('land')
                ? true : `'${card.name}' is a land.`;
        },
        enumerateAnswers: (state, choice) => {
            const victim = choice.counters!.victim as string;
            return [{ card: null },
                ...(state.fields.hand[victim] || [])
                    .filter(c => !getCardBehavior(getMtgDsl(), c).types.includes('land'))
                    .map(c => ({ card: c.id }))];
        },
        resolveChoice: (state, choice, answer, _chooserId) => {
            const t = (answer as { card?: string | null }).card;
            const victim = choice.counters!.victim as string;
            const seen = (state.fields.hand[victim] || []).map(c => c.id);
            const actions = seen.length ? [concealEntity({ entityIds: seen })] : [];
            if (!t) return actions;
            return [
                ...actions,
                revealEntity({ entityIds: [t], toPlayers: 'all' }),
                moveEntity({ entityId: t, toField: 'exile', toPlayerId: victim }),
                concealEntity({ entityIds: [t] }),
                modifyEntityCounter({ entityId: t, counterKey: 'impulsePlayableBy', operation: 'set', value: victim }),
                modifyEntityCounter({ entityId: t, counterKey: 'impulseTurn', operation: 'set', value: 9999 }),
                modifyEntityCounter({ entityId: t, counterKey: 'costPenalty', operation: 'set', value: 2 }),
            ];
        },
    },
};
