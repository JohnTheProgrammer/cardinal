/** Bespoke hooks for tamiyo_collector_of_tales — split from card.ts by migrate-cards-to-json.mjs
 *  (tier D; data half in card.json). Recurring shapes here are the queue for
 *  registry-helper promotion (3+ cards with the same hook → new primitive). */
import { concealEntity, getCardBehavior, revealEntity } from '@cardinal/engine/engine/index.js';
import { GameAction } from '@cardinal/engine/engine/types.js';
import { getMtgDsl } from '../../dsl-ref.js';
import { MtgCardDef, choiceTemplateId } from '../../types.js';
import { postChoice } from '../../utils.js';
import { moveEntity } from '../../writes.js';

export const abilities: NonNullable<MtgCardDef['abilities']> = {
                collect: {
                    name: 'Tamiyo +1: name a card, dig the top four', loyaltyCost: 1,
                    resolveEffect: (state, instance, controllerId, _targets) =>
                        postChoice(state, choiceTemplateId('tamiyo_collector_of_tales', 'name_a_card'), controllerId, {}, instance.id),
                },
                regrow: {
                    name: 'Tamiyo −3: a card back from your graveyard', loyaltyCost: -3,
                    validateTargets: (state, targets, casterId) =>
                        targets.length === 1 && (state.fields.graveyard[casterId] || []).some(c => c.id === targets[0])
                            ? true : 'Requires one target card in your own graveyard.',
                    resolveEffect: (state, _instance, controllerId, targets) => {
                        const card = (state.fields.graveyard[controllerId] || []).find(c => c.id === targets[0]);
                        return card ? [moveEntity({ entityId: card.id, toField: 'hand', toPlayerId: controllerId })] : [];
                    },
                },
            };

export const choices: NonNullable<MtgCardDef['choices']> = {
                name_a_card: {
                    name: 'Tamiyo +1: name a nonland card, then dig the top four',
                    // Authored enumeration (batch-5 pool sweep, task #6): the answer
                    // key is not soup-brewable — latent-unanswerable until enumerated.
                    enumerateAnswers: () => {
                        const names = new Set<string>();
                        for (const def of Object.values(getMtgDsl().cards ?? {})) {
                            if (def.name && !def.types.includes('land') && !def.types.includes('choice') && !def.types.includes('ability')) names.add(def.name);
                            if (names.size >= 60) break; // bounded — totality needs SOME, the client's type-to-search composes the rest
                        }
                        return [...names].map(name => ({ name }));
                    },
                    validateAnswer: (_state, _choice, answer) => {
                        const nm = (answer as { name?: unknown })?.name;
                        if (typeof nm !== 'string') return 'Answer must be { name: <a nonland card name> }.';
                        const ok = Object.values(getMtgDsl().cards ?? {}).some(def =>
                            def.name === nm && !def.types.includes('land'));
                        return ok ? true : `'${nm}' is not the name of a nonland card.`;
                    },
                    resolveChoice: (state, _choice, answer, chooserId) => {
                        const nm = (answer as { name: string }).name;
                        const top4 = (state.fields.deck[chooserId] || []).slice(0, 4);
                        if (top4.length === 0) return [];
                        const seen = top4.map(c => c.id);
                        const actions: GameAction[] = [
                            revealEntity({ entityIds: seen, toPlayers: 'all' }),
                        ];
                        for (const c of top4) {
                            const matches = getCardBehavior(getMtgDsl(), c).name === nm;
                            actions.push(moveEntity({
                                entityId: c.id,
                                toField: matches ? 'hand' : 'graveyard',
                                toPlayerId: chooserId,
                            }));
                        }
                        // Retract the reveal — static field visibility governs
                        // again (hand → owner only; graveyard is public).
                        actions.push(concealEntity({ entityIds: seen }));
                        return actions;
                    },
                },
            };
