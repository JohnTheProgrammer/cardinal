import { findEntity } from '../../../../engine/index.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { currentTypes, postChoice } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const councils_judgment = {
            id: 'councils_judgment', name: "Council's Judgment", types: ['sorcery'], manaCost: '1WW',
            text: "Will of the council — Starting with you, each player votes for a nonland permanent you don't control. Exile each permanent with the most votes or tied for most votes.",
            resolveEffect: (state, instance, controllerId, _t) =>
                postChoice(state, choiceTemplateId('councils_judgment', 'vote'), controllerId, { votes: '{}', caster: controllerId }, instance.id),
            choices: {
                vote: {
                    name: "Council's Judgment: vote for a nonland permanent you don't control",
                    // Authored enumeration (batch-5 pool sweep, task #6): 'vote'
                    // is not a soup-brewable key — the vote was latent-unanswerable
                    // at the seat until enumerated here.
                    enumerateAnswers: (state, choice) => {
                        const caster = choice.counters?.caster as string | undefined;
                        const out: unknown[] = [{ vote: null }];
                        for (const pid of state.players) {
                            if (pid === caster) continue;
                            for (const perm of state.fields.battlefield[pid] || []) {
                                if (!currentTypes(state, perm).includes('land')) out.push({ vote: perm.id });
                            }
                        }
                        return out;
                    },
                    validateAnswer: (state, choice, answer, _chooserId) => {
                        // "each player votes for a nonland permanent YOU don't
                        // control" — "you" is the SPELL'S controller (the caster),
                        // not the voting player. Every voter is bound to a
                        // permanent the caster doesn't control (CR 701.34 / the
                        // Council's Judgment ruling).
                        const caster = choice.counters!.caster as string;
                        const t = (answer as { vote?: unknown })?.vote;
                        if (t === null || t === undefined) {
                            // Only legal when NO qualifying permanent exists.
                            const any = state.players.some(p => p !== caster
                                && (state.fields.battlefield[p] || []).some(c => !currentTypes(state, c).includes('land')));
                            return any ? 'A qualifying permanent exists — you must vote.' : true;
                        }
                        if (typeof t !== 'string') return 'Answer must be { vote: <permanent id> } or { vote: null }.';
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, t);
                        return loc && loc.fieldName === 'battlefield' && loc.playerId !== caster
                            && !currentTypes(state, loc.entity as MtgCardInstance).includes('land')
                            ? true : `'${t}' is not a nonland permanent the caster doesn't control.`;
                    },
                    resolveChoice: (state, choice, answer, chooserId) => {
                        const votes = JSON.parse(choice.counters!.votes as string) as Record<string, number>;
                        const v = (answer as { vote?: string | null }).vote;
                        if (v) votes[v] = (votes[v] ?? 0) + 1;
                        const caster = choice.counters!.caster as string;
                        const order = [caster, ...state.players.filter(p => p !== caster)];
                        const next = order[order.indexOf(chooserId) + 1];
                        if (next !== undefined) {
                            return postChoice(state, choiceTemplateId('councils_judgment', 'vote'), next, {
                                votes: JSON.stringify(votes), caster,
                            }, `${choice.id}_${next}`);
                        }
                        // All votes in: exile every permanent tied for most.
                        const max = Math.max(0, ...Object.values(votes));
                        if (max === 0) return [];
                        return Object.entries(votes).filter(([, n]) => n === max).flatMap(([id]) => {
                            const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, id);
                            if (!loc || loc.fieldName !== 'battlefield') return [];
                            const perm = loc.entity as MtgCardInstance;
                            return [moveEntity({ entityId: id, toField: 'exile', toPlayerId: (perm.owner as string | undefined) ?? loc.playerId! })];
                        });
                    },
                },
            },
        } satisfies MtgCardDef;
