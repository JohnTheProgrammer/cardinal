import { concealEntity, getCardBehavior, revealEntity, shuffleField as shuffleFieldAction } from '../../../../engine/index.js';
import { GameAction } from '../../../../engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, choiceTemplateId } from '../../types.js';
import { postChoice } from '../../utils.js';
import { moveEntity } from '../../writes.js';

/** Typecycling's search (system ability, minted by CYCLE_CARD). */
export const cycling_search = {
            id: 'cycling_search', name: 'Typecycling — search', types: ['ability'],
            resolveEffect: (state, instance, controllerId, _t) => {
                const n = (state.fields.deck[controllerId] || []).length;
                if (n === 0) return [];
                return [
                    revealEntity({ field: 'deck', fieldPlayerId: controllerId, index: 0, amount: n, toPlayers: [controllerId] }),
                    ...postChoice(state, choiceTemplateId('cycling_search', 'pick'), controllerId, { subtypes: instance.counters!.subtypes as string }, instance.id),
                ];
            },
            choices: {
                pick: {
                    name: 'Typecycling: take a matching card to hand (or decline)',
                    validateAnswer: (state, choice, answer, chooserId) => {
                        const t = (answer as { cardId?: unknown })?.cardId;
                        if (t === null || t === undefined) return true;
                        if (typeof t !== 'string') return 'Answer must be { cardId } or { cardId: null }.';
                        const card = (state.fields.deck[chooserId] || []).find(c => c.id === t);
                        if (!card) return `'${t}' is not in your library.`;
                        const wanted = JSON.parse(choice.counters!.subtypes as string) as string[];
                        const subs = getCardBehavior(getMtgDsl(), card).subtypes ?? [];
                        return wanted.some(w => subs.includes(w)) ? true : `'${card.name}' does not match.`;
                    },
                    resolveChoice: (state, _choice, answer, chooserId) => {
                        const t = (answer as { cardId?: string | null }).cardId;
                        const seen = (state.fields.deck[chooserId] || []).map(c => c.id);
                        const actions: GameAction[] = [];
                        if (t) {
                            actions.push(revealEntity({ entityIds: [t], toPlayers: 'all' }));
                            actions.push(moveEntity({ entityId: t, toField: 'hand', toPlayerId: chooserId }));
                        }
                        // Conceal the whole revealed set, INCLUDING the taken card —
                        // its public "taken" reveal is momentary and it then sits in
                        // (private) hand, so leaving it un-concealed is a standing
                        // leak (known to every player forever).
                        actions.push(concealEntity({ entityIds: seen }));
                        actions.push(shuffleFieldAction({ field: 'deck', playerId: chooserId }));
                        return actions;
                    },
                },
            },
        } satisfies MtgCardDef;
