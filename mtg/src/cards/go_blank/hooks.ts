/** Bespoke hooks for go_blank (data half in card.json): the victim picks two
 *  discards (their choice — a pickN over their hand), then their graveyard
 *  (fresh discards included) is exiled in the continuation. */
import { findEntity } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { enumerateIdCombinations, postChoice } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const validateTargets: NonNullable<MtgCardDef['validateTargets']> = (state, targets) =>
    targets.length === 1 && state.players.includes(targets[0]!) ? true : 'Requires one target player.';

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, instance, _c, targets) => {
    const victim = targets[0];
    if (!victim || !state.players.includes(victim)) return [];
    if ((state.fields.hand[victim] || []).length === 0) {
        // Nothing to discard — straight to the graveyard exile.
        return (state.fields.graveyard[victim] || []).map(c =>
            moveEntity({ entityId: c.id, toField: 'exile', toPlayerId: victim }));
    }
    return postChoice(state, choiceTemplateId('go_blank', 'toss'), victim, {}, instance.id);
};

export const choices: NonNullable<MtgCardDef['choices']> = {
    toss: {
        name: 'Go Blank: discard two cards (then your graveyard is exiled)',
        validateAnswer: (state, _choice, answer, chooserId) => {
            const d = (answer as { discard?: unknown })?.discard;
            const hand = state.fields.hand[chooserId] || [];
            const need = Math.min(2, hand.length);
            if (!Array.isArray(d) || d.some(x => typeof x !== 'string')) return 'Answer must be { discard: string[] }.';
            if (new Set(d).size !== d.length || d.length !== need) return `Discard exactly ${need} card(s).`;
            return (d as string[]).every(id => hand.some(c => c.id === id)) ? true : 'Every discard must be in your hand.';
        },
        enumerateAnswers: (state, _choice, chooserId) => {
            const ids = (state.fields.hand[chooserId] || []).map(c => c.id);
            const need = Math.min(2, ids.length);
            return enumerateIdCombinations(ids, need).slice(0, 50).map(discard => ({ discard }));
        },
        resolveChoice: (state, _choice, answer, chooserId) => {
            const d = (answer as { discard: string[] }).discard;
            // Explicit move BEFORE the semantic DISCARD_CARD: dispatch is
            // breadth-first, so the later exile writes in THIS batch would
            // otherwise run before DISCARD_CARD's own child move lands the
            // cards in the graveyard (DISCARD_CARD then no-ops on a card
            // already gone from hand, but still fires discard listeners).
            const actions: GameAction[] = [];
            for (const id of d) {
                const card = (state.fields.hand[chooserId] || []).find(c => c.id === id);
                actions.push(moveEntity({ entityId: id, toField: 'graveyard', toPlayerId: ((card as MtgCardInstance | undefined)?.owner as string | undefined) ?? chooserId }));
                actions.push({ type: 'DISCARD_CARD', payload: { playerId: chooserId, cardId: id } });
            }
            for (const c of state.fields.graveyard[chooserId] || []) {
                actions.push(moveEntity({ entityId: c.id, toField: 'exile', toPlayerId: chooserId }));
            }
            // The just-discarded pair lands in the graveyard earlier in this
            // same batch, then these exiles sweep it — order is serial.
            for (const id of d) actions.push(moveEntity({ entityId: id, toField: 'exile', toPlayerId: chooserId }));
            return actions;
        },
    },
};
