import { concealEntity, modifyEntityCounter, revealEntity } from '../../../../engine/index.js';
import { GameAction } from '../../../../engine/types.js';
import { MtgCardDef, choiceTemplateId } from '../../types.js';
import { postChoice } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const expressive_iteration = {
            id: 'expressive_iteration', name: 'Expressive Iteration', types: ['sorcery'], manaCost: 'UR',
            text: 'Look at the top three cards of your library. Put one of them into your hand, put one of them on the bottom of your library, and exile one of them. You may play the exiled card this turn.',
            resolveEffect: (state, instance, controllerId, _t) => {
                const n = Math.min(3, (state.fields.deck[controllerId] || []).length);
                if (n === 0) return [];
                return [
                    revealEntity({ field: 'deck', fieldPlayerId: controllerId, index: 0, amount: n, toPlayers: [controllerId] }),
                    ...postChoice(state, choiceTemplateId('expressive_iteration', 'sort'), controllerId, { n }, instance.id),
                ];
            },
            choices: {
                sort: {
                    name: 'Expressive Iteration: hand / bottom / exile-to-play',
                    validateAnswer: (state, choice, answer, chooserId) => {
                        const a = answer as { hand?: unknown; bottom?: unknown; exile?: unknown };
                        const n = choice.counters!.n as number;
                        const top = (state.fields.deck[chooserId] || []).slice(0, n).map(c => c.id);
                        const picks = [a.hand, a.bottom, a.exile].filter(x => x !== undefined && x !== null) as unknown[];
                        if (picks.some(x => typeof x !== 'string') || picks.length !== n || new Set(picks).size !== n) {
                            return `Assign each of the top ${n} to exactly one of hand/bottom/exile.`;
                        }
                        for (const id of picks as string[]) {
                            if (!top.includes(id)) return `'${id}' is not among the top ${n}.`;
                        }
                        return true;
                    },
                    // `{hand: id, bottom: id, exile: id}` assigns each of the top-n to a
                    // DISTINCT bin — a compound the generic soup can't brew (its keys
                    // aren't in the single-id vocabulary). Enumerate every injective
                    // mapping of the revealed cards onto the three bins, bounded.
                    enumerateAnswers: (state, choice, chooserId) => {
                        const n = choice.counters!.n as number;
                        const top = (state.fields.deck[chooserId] || []).slice(0, n).map(c => c.id);
                        const bins = ['hand', 'bottom', 'exile'] as const;
                        const out: Record<string, string>[] = [];
                        const used = [false, false, false];
                        const assign: Record<string, string> = {};
                        const rec = (i: number): boolean => {
                            if (i === top.length) { out.push({ ...assign }); return out.length < 50; }
                            for (let b = 0; b < bins.length; b++) {
                                if (used[b]) continue;
                                const bin = bins[b]!;
                                used[b] = true; assign[bin] = top[i]!;
                                const keepGoing = rec(i + 1);
                                delete assign[bin]; used[b] = false;
                                if (!keepGoing) return false;
                            }
                            return true;
                        };
                        if (top.length === 0) return [{}];
                        rec(0);
                        return out;
                    },
                    resolveChoice: (state, _choice, answer, chooserId) => {
                        const a = answer as { hand?: string | null; bottom?: string | null; exile?: string | null };
                        const actions: GameAction[] = [];
                        if (a.hand) {
                            actions.push(moveEntity({ entityId: a.hand, toField: 'hand', toPlayerId: chooserId }));
                            // Retract the look-time reveal — it's the chooser's own
                            // hand now, but leaving the record stale is exactly the
                            // phantom-reveal class (an entity flagged revealed that
                            // no longer needs to be).
                            actions.push(concealEntity({ entityIds: [a.hand] }));
                        }
                        if (a.bottom) {
                            actions.push(concealEntity({ entityIds: [a.bottom] }));
                            actions.push(moveEntity({ entityId: a.bottom, toField: 'deck', toPlayerId: chooserId }));
                        }
                        if (a.exile) {
                            actions.push(revealEntity({ entityIds: [a.exile], toPlayers: 'all' }));
                            actions.push(moveEntity({ entityId: a.exile, toField: 'exile', toPlayerId: chooserId }));
                            // Exile is public by default, so the move above already
                            // makes it visible to everyone — retract the now-moot
                            // reveals-store record.
                            actions.push(concealEntity({ entityIds: [a.exile] }));
                            actions.push(modifyEntityCounter({ entityId: a.exile, counterKey: 'impulsePlayableBy', operation: 'set', value: chooserId }));
                            actions.push(modifyEntityCounter({ entityId: a.exile, counterKey: 'impulseTurn', operation: 'set', value: state.turnState.turnNumber }));
                        }
                        return actions;
                    },
                },
            },
        } satisfies MtgCardDef;
