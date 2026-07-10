import { concealEntity, findEntity, revealEntity, shuffleField as shuffleFieldAction } from '../../../../engine/index.js';
import { GameAction } from '../../../../engine/types.js';
import { MtgCardDef, MtgCardInstance, MtgCounters, MtgEntityDef, MtgFields, choiceTemplateId } from '../../types.js';
import { postChoice, targetCreature } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const jace_the_mind_sculptor = {
            id: 'jace_the_mind_sculptor', name: 'Jace, the Mind Sculptor', types: ['planeswalker'], manaCost: '2UU',
            text: "+2: Fateseal 1 a player. 0: Brainstorm. −1: Unsummon. −12: Exile target player's library; they shuffle their hand into it.",
            supertypes: ['Legendary'], subtypes: ['Jace'], loyalty: 3,
            abilities: {
                fateseal: {
                    name: "Jace +2: peek at a player's top card", loyaltyCost: 2,
                    validateTargets: (state, targets) =>
                        targets.length === 1 && state.players.includes(targets[0]!)
                            ? true : 'Requires one target player.',
                    resolveEffect: (state, instance, controllerId, targets) => {
                        const victim = targets[0]!;
                        if ((state.fields.deck[victim] || []).length === 0) return [];
                        return [
                            revealEntity({ field: 'deck', fieldPlayerId: victim, index: 0, amount: 1, toPlayers: [controllerId] }),
                            ...postChoice(state, choiceTemplateId('jace_the_mind_sculptor', 'seal'), controllerId, { victim }, instance.id),
                        ];
                    },
                },
                brainstorm: {
                    name: 'Jace 0: Brainstorm', loyaltyCost: 0,
                    resolveEffect: (state, instance, controllerId, _targets) => [
                        { type: 'DRAW_CARD', payload: { playerId: controllerId, count: 3 } },
                        ...postChoice(state, choiceTemplateId('brainstorm', 'putback'), controllerId, {}, instance.id),
                    ],
                },
                repulse: {
                    name: 'Jace −1: bounce a creature', loyaltyCost: -1,
                    validateTargets: targetCreature('a creature on the battlefield'),
                    resolveEffect: (state, _i, _c, targets) => {
                        const loc = findEntity<MtgCounters, MtgFields, MtgCardDef, MtgEntityDef>(state, targets[0]!);
                        if (!loc || loc.fieldName !== 'battlefield') return [];
                        const perm = loc.entity as MtgCardInstance;
                        return [moveEntity({ entityId: perm.id, toField: 'hand', toPlayerId: (perm.owner as string | undefined) ?? loc.playerId! })];
                    },
                },
                oblivion: {
                    name: "Jace −12: unmake a library", loyaltyCost: -12,
                    validateTargets: (state, targets) =>
                        targets.length === 1 && state.players.includes(targets[0]!)
                            ? true : 'Requires one target player.',
                    resolveEffect: (state, _i, _c, targets) => {
                        const victim = targets[0]!;
                        return [
                            ...(state.fields.deck[victim] || []).map(c => moveEntity({ entityId: c.id, toField: 'exile', toPlayerId: victim })),
                            ...(state.fields.hand[victim] || []).map(c => moveEntity({ entityId: c.id, toField: 'deck', toPlayerId: victim })),
                            shuffleFieldAction({ field: 'deck', playerId: victim }),
                        ];
                    },
                },
            },
            choices: {
                seal: {
                    name: 'Jace fateseal: bottom their top card?',
                    validateAnswer: (_state, _choice, answer) =>
                        typeof (answer as { toBottom?: unknown })?.toBottom === 'boolean'
                            ? true : 'Answer must be { toBottom: boolean }.',
                    resolveChoice: (state, choice, answer, _chooserId) => {
                        const victim = choice.counters!.victim as string;
                        const top = (state.fields.deck[victim] || [])[0];
                        if (!top) return [];
                        const actions: GameAction[] = [concealEntity({ entityIds: [top.id] })];
                        if ((answer as { toBottom: boolean }).toBottom) {
                            actions.push(moveEntity({ entityId: top.id, toField: 'deck', toPlayerId: victim }));
                        }
                        return actions;
                    },
                },
            },
        } satisfies MtgCardDef;
