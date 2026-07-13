/** Bespoke hooks for graveyard_glutton — the Trespasser's night face
 *  (CR 726 nightbound; non-deckable). The plunder scales to TWO cards from
 *  ANY graveyards, draining 1 per creature card exiled. */
import { findEntity, getCardBehavior } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { expireSourceNotOnBattlefield, gainLife, postChoice } from '../../utils.js';
import { modifyCounter, moveEntity } from '../../writes.js';

const anyGraveyardCards = (state: Parameters<NonNullable<MtgCardDef['resolveEffect']>>[0]) =>
    state.players.flatMap(p => state.fields.graveyard[p] || []);

export const triggers: NonNullable<MtgCardDef['triggers']> = {
    glut_enter: {
        on: 'PERMANENT_ENTERED',
        isExpired: expireSourceNotOnBattlefield,
        handle: (state, self, action, index) => {
            if (action.payload?.entityId !== self.id) return [];
            const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
            if (!controller || anyGraveyardCards(state).length === 0) return [];
            return postChoice(state, choiceTemplateId('graveyard_glutton', 'gorge'), controller, {}, index);
        },
    },
    glut_attack: {
        on: 'DECLARE_ATTACKERS',
        isExpired: expireSourceNotOnBattlefield,
        handle: (state, self, action, index) => {
            if (!((action.payload?.attackerIds as string[] | undefined) ?? []).includes(self.id)) return [];
            const controller = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, self.id)?.playerId;
            if (!controller || anyGraveyardCards(state).length === 0) return [];
            return postChoice(state, choiceTemplateId('graveyard_glutton', 'gorge'), controller, {}, index);
        },
    },
};

export const choices: NonNullable<MtgCardDef['choices']> = {
    gorge: {
        name: 'Graveyard Glutton: exile up to two cards from graveyards',
        validateAnswer: (state, _choice, answer) => {
            const cards = (answer as { cards?: unknown })?.cards;
            if (cards == null) return true; // "up to two"
            if (!Array.isArray(cards) || cards.some(x => typeof x !== 'string') || cards.length > 2
                || new Set(cards).size !== cards.length) return 'Answer must be { cards: <up to two graveyard card ids> }.';
            return (cards as string[]).every(id => anyGraveyardCards(state).some(c => c.id === id))
                ? true : 'Every card must be in a graveyard.';
        },
        enumerateAnswers: (state) => {
            const ids = anyGraveyardCards(state).map(c => c.id);
            const out: unknown[] = [{}];
            for (const id of ids) out.push({ cards: [id] });
            for (let i = 0; i < ids.length && i < 8; i++) {
                for (let j = i + 1; j < ids.length && j < 8; j++) out.push({ cards: [ids[i], ids[j]] });
            }
            return out;
        },
        resolveChoice: (state, _choice, answer, chooserId) => {
            const cards = ((answer as { cards?: string[] })?.cards ?? []);
            const actions: GameAction[] = [];
            let creatures = 0;
            for (const id of cards) {
                const owner = state.players.find(p => (state.fields.graveyard[p] || []).some(c => c.id === id));
                if (!owner) continue;
                const card = (state.fields.graveyard[owner] || []).find(c => c.id === id)!;
                if (getCardBehavior(getMtgDsl(), card).types.includes('creature')) creatures += 1;
                actions.push(moveEntity({ entityId: id, toField: 'exile', toPlayerId: owner }));
            }
            const opponent = state.players.find(p => p !== chooserId);
            if (creatures > 0 && opponent) {
                actions.push(modifyCounter({ counterId: 'health', playerId: opponent, operation: 'add', value: -creatures }));
                actions.push(...gainLife(state, chooserId, creatures));
            }
            return actions;
        },
    },
};
