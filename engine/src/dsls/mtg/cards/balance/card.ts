import { GameAction } from '../../../../engine/types.js';
import { MtgCardDef, choiceTemplateId } from '../../types.js';
import { canForceSacrifice, currentTypes, enumerateIdCombinations, isCreatureNow, postChoice } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const balance = {
            id: 'balance', name: 'Balance', types: ['sorcery'], manaCost: '1W',
            text: 'Each player chooses a number of lands they control equal to the number of lands controlled by the player who controls the fewest, then sacrifices the rest. Players discard cards and sacrifice creatures the same way.',
            resolveEffect: (state, instance, controllerId, _t) => {
                const actions: GameAction[] = [];
                const count = (pid: string, kind: 'land' | 'creature') =>
                    (state.fields.battlefield[pid] || []).filter(c => kind === 'creature'
                        ? isCreatureNow(state, c) : currentTypes(state, c).includes('land')).length;
                const minLands = Math.min(...state.players.map(p => count(p, 'land')));
                const minCreatures = Math.min(...state.players.map(p => count(p, 'creature')));
                const minHand = Math.min(...state.players.map(p => (state.fields.hand[p] || []).length));
                for (const pid of state.players) {
                    // Land / creature sacrifice is opponent-forced for a protected
                    // opponent (Tamiyo — lands and creatures are permanents): skip
                    // posting the pile choice to a shielded victim.
                    if (count(pid, 'land') > minLands && canForceSacrifice(state, pid, controllerId)) {
                        actions.push(...postChoice(state, choiceTemplateId('balance', 'keep'), pid, { kind: 'land', keep: minLands }, `${instance.id}_l_${pid}`));
                    }
                    if (count(pid, 'creature') > minCreatures && canForceSacrifice(state, pid, controllerId)) {
                        actions.push(...postChoice(state, choiceTemplateId('balance', 'keep'), pid, { kind: 'creature', keep: minCreatures }, `${instance.id}_c_${pid}`));
                    }
                    // Hand discard rides the discard replacement (causer stamped).
                    if ((state.fields.hand[pid] || []).length > minHand) {
                        actions.push(...postChoice(state, choiceTemplateId('balance', 'keep'), pid, { kind: 'hand', keep: minHand, causer: controllerId }, `${instance.id}_h_${pid}`));
                    }
                }
                return actions;
            },
            choices: {
                keep: {
                    name: 'Balance: choose what to keep; the rest goes',
                    validateAnswer: (state, choice, answer, chooserId) => {
                        const keepIds = (answer as { keep?: unknown })?.keep;
                        const n = choice.counters!.keep as number;
                        const kind = choice.counters!.kind as string;
                        if (!Array.isArray(keepIds) || keepIds.some(k => typeof k !== 'string')
                            || keepIds.length !== n || new Set(keepIds).size !== keepIds.length) {
                            return `Answer must be { keep: [${n} ids] }.`;
                        }
                        for (const id of keepIds as string[]) {
                            if (kind === 'hand') {
                                if (!(state.fields.hand[chooserId] || []).some(c => c.id === id)) return `'${id}' is not in your hand.`;
                            } else {
                                const perm = (state.fields.battlefield[chooserId] || []).find(c => c.id === id);
                                if (!perm) return `'${id}' is not a permanent you control.`;
                                const ok = kind === 'creature' ? isCreatureNow(state, perm) : currentTypes(state, perm).includes('land');
                                if (!ok) return `'${id}' is not a ${kind}.`;
                            }
                        }
                        return true;
                    },
                    // `{keep: [n ids]}` — choose exactly n of the kind's pool to keep
                    // (the rest is sacrificed/discarded). An id-array the generic soup
                    // never brews; enumerate C(pool, n) over the chooser's own hand /
                    // creatures / lands (all in their view).
                    enumerateAnswers: (state, choice, chooserId) => {
                        const n = choice.counters!.keep as number;
                        const kind = choice.counters!.kind as string;
                        const pool = (kind === 'hand'
                            ? (state.fields.hand[chooserId] || [])
                            : (state.fields.battlefield[chooserId] || []).filter(c =>
                                kind === 'creature' ? isCreatureNow(state, c) : currentTypes(state, c).includes('land'))
                        ).map(c => c.id);
                        return enumerateIdCombinations(pool, n).map(keep => ({ keep }));
                    },
                    resolveChoice: (state, choice, answer, chooserId) => {
                        const keep = new Set((answer as { keep: string[] }).keep);
                        const kind = choice.counters!.kind as string;
                        if (kind === 'hand') {
                            const causer = choice.counters?.causer as string | undefined;
                            return (state.fields.hand[chooserId] || [])
                                .filter(c => !keep.has(c.id))
                                .map(c => ({ type: 'DISCARD_CARD', payload: { playerId: chooserId, cardId: c.id, ...(causer !== undefined ? { causedBy: causer } : {}) } }) as GameAction);
                        }
                        return (state.fields.battlefield[chooserId] || [])
                            .filter(c => !keep.has(c.id) && (kind === 'creature' ? isCreatureNow(state, c) : currentTypes(state, c).includes('land')))
                            .flatMap(c => kind === 'creature'
                                ? [{ type: 'CREATURE_DIED', payload: { entityId: c.id, toZone: 'graveyard', controllerId: chooserId, permanentType: 'creature' } } as GameAction]
                                : [moveEntity({ entityId: c.id, toField: 'graveyard', toPlayerId: (c.owner as string | undefined) ?? chooserId })]);
                    },
                },
            },
        } satisfies MtgCardDef;
