/** Bespoke hooks for emergent_ultimatum (data half in card.json): the ugin
 *  id-array search (up to 3 monocolored, distinct NAMES) → exile; the
 *  opponent bins one back (shuffled in); the rest get the etali free-cast
 *  stamps. DIVERGENCE: the free casts are impulse-style "this turn" instead
 *  of strictly during resolution (more permissive, same combo line). Self
 *  exiles via the stackDestination stamp. */
import { concealEntity, getCardBehavior, modifyEntityCounter, shuffleField } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, MtgCardInstance, choiceTemplateId } from '../../types.js';
import { cardColors, enumerateIdCombinations, postChoice, postLibrarySearch, stampGrantedCast } from '../../utils.js';
import { moveEntity } from '../../writes.js';

const monocolored = (state: Parameters<NonNullable<MtgCardDef['resolveEffect']>>[0], c: MtgCardInstance) =>
    cardColors(getCardBehavior(getMtgDsl(), c)).length === 1;

export const resolveEffect: NonNullable<MtgCardDef['resolveEffect']> = (state, instance, controllerId, _targets) =>
    (state.fields.deck[controllerId] || []).length > 0
        ? postLibrarySearch(state, choiceTemplateId('emergent_ultimatum', 'assemble'), controllerId, {}, instance.id)
        : [];

// "Exile Emergent Ultimatum." — terminal-zone override as a resolveSpell
// (the time_spiral lesson: a resolveEffect-time stackDestination is stale).
export const resolveSpell: NonNullable<MtgCardDef['resolveSpell']> = (_state, instance, controllerId, _t) => [
    moveEntity({ entityId: instance.id, toField: 'exile', toPlayerId: controllerId }),
];

export const choices: NonNullable<MtgCardDef['choices']> = {
    assemble: {
        name: 'Emergent Ultimatum: exile up to three monocolored cards with different names',
        validateAnswer: (state, _choice, answer, chooserId) => {
            const ids = (answer as { cardIds?: unknown })?.cardIds;
            if (!Array.isArray(ids) || ids.some(x => typeof x !== 'string')) return 'Answer must be { cardIds: string[] } (up to three).';
            if (ids.length > 3 || new Set(ids).size !== ids.length) return 'Up to three distinct cards.';
            const deck = state.fields.deck[chooserId] || [];
            const names = new Set<string>();
            for (const id of ids as string[]) {
                const card = deck.find(c => c.id === id);
                if (!card) return `'${id}' is not in your library.`;
                if (!monocolored(state, card)) return `'${card.name}' is not monocolored.`;
                if (names.has(card.name)) return `Two picks share the name '${card.name}'.`;
                names.add(card.name);
            }
            return true;
        },
        enumerateAnswers: (state, _choice, chooserId) => {
            const deck = state.fields.deck[chooserId] || [];
            const byName = new Map<string, string>();
            for (const c of deck) {
                if (monocolored(state, c) && !byName.has(c.name)) byName.set(c.name, c.id);
            }
            const ids = [...byName.values()];
            const out: unknown[] = [{ cardIds: [] }]; // "up to" — fail to find is legal
            const k = Math.min(3, ids.length);
            if (k > 0) for (const combo of enumerateIdCombinations(ids, k, 30)) out.push({ cardIds: combo });
            return out;
        },
        resolveChoice: (state, _choice, answer, chooserId) => {
            const ids = (answer as { cardIds: string[] }).cardIds
                .filter(id => (state.fields.deck[chooserId] || []).some(c => c.id === id));
            const deckIds = (state.fields.deck[chooserId] || []).map(c => c.id);
            const rest = deckIds.filter(id => !ids.includes(id));
            const actions: GameAction[] = [
                ...ids.map(id => moveEntity({ entityId: id, toField: 'exile', toPlayerId: chooserId })),
                ...(rest.length > 0 ? [concealEntity({ entityIds: rest })] : []),
                shuffleField({ field: 'deck', playerId: chooserId }),
            ];
            const opponent = state.players.find(p => p !== chooserId);
            if (ids.length > 0 && opponent) {
                // The exiled picks are public — the opponent bins one.
                actions.push(...postChoice(state, choiceTemplateId('emergent_ultimatum', 'bin'), opponent,
                    { cards: ids.join(','), caster: chooserId }, chooserId));
            }
            return actions;
        },
    },
    bin: {
        name: 'Emergent Ultimatum: choose one card to shuffle back into its owner\'s library',
        validateAnswer: (_state, choice, answer) => {
            const pick = (answer as { card?: unknown })?.card;
            const ids = (choice.counters!.cards as string).split(',');
            return typeof pick === 'string' && ids.includes(pick)
                ? true : 'Answer must be { card: <one of the exiled picks> }.';
        },
        enumerateAnswers: (_state, choice) =>
            (choice.counters!.cards as string).split(',').map(card => ({ card })),
        resolveChoice: (state, choice, answer, _chooserId) => {
            const pick = (answer as { card: string }).card;
            const caster = choice.counters!.caster as string;
            const ids = (choice.counters!.cards as string).split(',');
            const actions: GameAction[] = [
                moveEntity({ entityId: pick, toField: 'deck', toPlayerId: caster }),
                concealEntity({ entityIds: [pick] }),
                shuffleField({ field: 'deck', playerId: caster }),
            ];
            for (const id of ids) {
                if (id === pick) continue;
                if (!(state.fields.exile[caster] || []).some(c => c.id === id)) continue;
                actions.push(
                    ...stampGrantedCast(id, '0', state.turnState.turnNumber),
                    modifyEntityCounter({ entityId: id, counterKey: 'impulsePlayableBy', operation: 'set', value: caster }),
                );
            }
            return actions;
        },
    },
};
