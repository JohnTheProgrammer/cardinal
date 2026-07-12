import { shuffleField as shuffleFieldAction } from '../../../../engine/index.js';
import { MtgCardDef } from '../../types.js';
import { postChoice } from '../../utils.js';
import { modifyCounter, moveEntity } from '../../writes.js';

/**
         * The cleanup step's discard-to-hand-size choice (CR 514.1). Authored
         * directly as a `types: ['choice']` template — not lifted from a card —
         * because it belongs to the TURN STRUCTURE, not to any card: the
         * cleanup phase posts it whenever the active player is over
         * MAX_HAND_SIZE. Params: `excess` (how many must go).
         */
        /**
         * The opening decision (CR 103.5, London mulligan) — a standard
         * pending choice, seeded per player by onSetup rather than posted
         * mid-resolution. Answer { mulligan: true } to shuffle up and draw a
         * fresh 7 (the continuation re-posts the next round's decision at the
         * BACK of the queue, giving CR 103.5's announce-in-turn-order rounds);
         * answer { keep: true, bottom: [...] } to keep, owing exactly one
         * bottomed card per mulligan taken (bottoming appends; top is index 0).
         */
export const mulligan = {
            id: 'mulligan', name: 'Keep your opening hand or take a London mulligan', types: ['choice'],
            // Opening mulligans are SEQUENTIAL in turn order (CR 103.4: the
            // starting player declares first, then each other player — batch 11
            // reverting batch 8's simultaneous reading; the `concurrent`
            // machinery this exercised STAYS for games that are simultaneous,
            // e.g. Hearthstone). onSetup seeds both choices FIFO in APNAP
            // order and a re-posted mulligan round re-queues at the tail, so
            // strict head-of-queue answering IS the paper announcement order:
            // P1 declares, P2 declares, next round. The waiting seat's client
            // shows a "you mulligan second" prompt instead of a dead screen.
            validateAnswer: (state, _choice, answer, chooserId) => {
                const a = answer as { mulligan?: unknown; keep?: unknown; bottom?: unknown } | undefined;
                if (a?.mulligan === true) return true;
                if (a?.keep !== true) return 'Answer must be { mulligan: true } or { keep: true, bottom: string[] }.';
                const owed = state.counters.mulligans_taken[chooserId] ?? 0;
                const bottom = a.bottom ?? [];
                if (!Array.isArray(bottom) || bottom.some(id => typeof id !== 'string')) {
                    return 'bottom must be string[] (card ids from your hand).';
                }
                if (new Set(bottom).size !== bottom.length) return 'Duplicate card ids.';
                if (bottom.length !== owed) {
                    return `You must put exactly ${owed} card(s) on the bottom of your library (chose ${bottom.length}).`;
                }
                const hand = state.fields.hand[chooserId] || [];
                for (const id of bottom as string[]) {
                    if (!hand.some(c => c.id === id)) return `'${id}' is not in your hand.`;
                }
                return true;
            },
            resolveChoice: (state, choice, answer, chooserId) => {
                const a = answer as { mulligan?: boolean; bottom?: string[] };
                if (a.mulligan === true) {
                    // FIFO does the sequencing: moves rebuild the library, the
                    // shuffle reorders it, the chained draw pulls the fresh 7.
                    const hand = state.fields.hand[chooserId] ?? [];
                    return [
                        ...hand.map(c => moveEntity({ entityId: c.id, toField: 'deck', toPlayerId: chooserId })),
                        shuffleFieldAction({ field: 'deck', playerId: chooserId }),
                        { type: 'DRAW_CARD', payload: { playerId: chooserId, count: 7 } },
                        modifyCounter({ counterId: 'mulligans_taken', playerId: chooserId, operation: 'add', value: 1 }),
                        ...postChoice(state, 'mulligan', chooserId, {}, `again_${choice.id}`),
                    ];
                }
                return (a.bottom ?? []).map(cardId =>
                    moveEntity({ entityId: cardId, toField: 'deck', toPlayerId: chooserId }));
            },
        } satisfies MtgCardDef;
